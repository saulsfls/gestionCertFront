import {
  Component,
  OnInit,
  ChangeDetectorRef,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';

import { PtService } from '../../../../services/database/external/pt.service';
import {
  EquipmentService,
  PatronCruzado,
} from '../../../../services/database/external/equipment.service';
import { AlertService } from '../../../../services/core/alert.service';
import { CatalogoService } from '../../../../services/database/home/catalogo.service';
import { HojadatosService } from '../../../../services/database/home/hojadatos.service';
import {
  DataSheet,
  DataSheetUpdate,
} from '../../../../models/hojadatos.models';

// ── Tipos (idénticos a Tomadatosexp) ──
interface DataTableColumn {
  key: string;
  label: string;
  unit?: string;
  type: 'number' | 'string';
}

type DataTableRow = Record<string, string | number | null>;

interface DataTable {
  clave_u: string;
  unit: string;
  ref_value: number;
  ref_value_mode: 'existing' | 'new';
  comments: string;
  columns: DataTableColumn[];
  rows: DataTableRow[];
}

interface PtAsociado {
  pt: string;
  descripcion: string;
}

interface PatronConPts {
  id: string;
  name: string;
  pts: string[];
}

interface UnidadOpcion {
  simbolo: string;
  nombre: string;
}

interface RefValueOpcion {
  value: number;
  unit: string;
}

const CLAVE_U_FIJA = 'U5, U6';

@Component({
  selector: 'app-edithojadatos',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './edithojadatos.html',
  styleUrl: './edithojadatos.css',
})
export class Edithojadatos implements OnInit {
  private ptService = inject(PtService);
  private equipmentService = inject(EquipmentService);
  private alert = inject(AlertService);
  private catalogoService = inject(CatalogoService);
  private hojaService = inject(HojadatosService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private cdr = inject(ChangeDetectorRef);

  // ── Estado ──
  cargando = false;
  guardando = false;

  /** id de la hoja que se está editando (null = no encontrada) */
  hojaId: number | null = null;

  patrones: PatronConPts[] = [];
  private ptDescripcionPorId = new Map<string, string>();

  patronSeleccionadoId = '';
  ptSeleccionado = '';
  ptsDisponibles: PtAsociado[] = [];

  tablas: DataTable[] = [];
  unidadesOpciones: UnidadOpcion[] = [];
  valoresReferenciaDisponibles: RefValueOpcion[] = [];

  /** key de columna de referencia por índice de tabla (para validar error) */
  private columnaRefPorTabla = new Map<number, string>();

  // ── Ciclo de vida ──
  async ngOnInit(): Promise<void> {
    await this.cargarTodoAsync();
    this.cargarUnidadesCatalogo();

    const idParam = this.route.snapshot.paramMap.get('id');
    const id = idParam ? Number(idParam) : NaN;
    if (!Number.isFinite(id)) {
      this.alert.error('ID de hoja inválido.', 'Error de navegación');
      this.router.navigate(['/hoja-datos-admin']);
      return;
    }
    this.hojaId = id;
    this.cargarHoja(id);
  }

  // ── Carga de catálogos ──
  private cargarTodoAsync(): Promise<void> {
    this.cargando = true;
    return new Promise<void>((resolve) => {
      this.ptService.obtenerPt().subscribe({
        next: (ptRaw: any[]) => {
          this.ptDescripcionPorId.clear();
          for (const pt of ptRaw ?? []) {
            const id = String(pt?.id ?? pt?.pt ?? '').trim();
            if (!id) continue;
            const desc = String(
              pt?.description ?? pt?.name ?? pt?.descripcion ?? ''
            ).trim();
            this.ptDescripcionPorId.set(id, desc || id);
          }
          this.cargarPatrones(resolve);
        },
        error: () => this.cargarPatrones(resolve),
      });
    });
  }

  private cargarPatrones(resolve: () => void): void {
    this.equipmentService.getPatronesCruzados().subscribe({
      next: (pc: PatronCruzado[]) => {
        this.patrones = this.agruparPatronesConPts(pc);
        this.cargando = false;
        this.cdr.detectChanges();
        resolve();
      },
      error: () => {
        this.cargando = false;
        this.cdr.detectChanges();
        resolve();
      },
    });
  }

  private agruparPatronesConPts(pc: PatronCruzado[]): PatronConPts[] {
    const mapa = new Map<string, { name: string; pts: Set<string> }>();
    for (const p of pc) {
      const id = String(p.id || '').trim();
      if (!id) continue;
      const ptId = String(p.pt ?? '').trim();
      if (!ptId) continue;
      if (!mapa.has(id)) mapa.set(id, { name: p.name || id, pts: new Set() });
      mapa.get(id)!.pts.add(ptId);
    }
    return Array.from(mapa.entries())
      .map(([id, v]) => ({
        id,
        name: v.name,
        pts: Array.from(v.pts).sort((a, b) => a.localeCompare(b, 'es')),
      }))
      .sort((a, b) => a.id.localeCompare(b.id, 'es'));
  }

  private cargarUnidadesCatalogo(): void {
    this.catalogoService.cargarCatalogo().subscribe({
      next: () => {
        const simbolos = this.catalogoService.todasLasUnidades();
        const opts: UnidadOpcion[] = [];
        const vistos = new Set<string>();
        for (const s of simbolos) {
          if (vistos.has(s)) continue;
          vistos.add(s);
          const info = this.catalogoService.infoUnidad(s);
          opts.push({ simbolo: s, nombre: info?.nombre?.trim() || s });
        }
        this.unidadesOpciones = opts.sort((a, b) =>
          a.nombre.localeCompare(b.nombre, 'es')
        );
        this.cdr.detectChanges();
      },
      error: () => {
        this.unidadesOpciones = [];
      },
    });
  }

  private cargarValoresReferencia(equipmentId: string): void {
    if (!equipmentId) {
      this.valoresReferenciaDisponibles = [];
      return;
    }
    this.hojaService.porEquipo(equipmentId).subscribe({
      next: (hojas: DataSheet[]) => {
        const mapa = new Map<string, RefValueOpcion>();
        for (const h of hojas ?? []) {
          // Excluir la propia hoja en edición (para que no aparezca su ref como "existente")
          if (h.id === this.hojaId) continue;
          const data = this.hojaService.parseData<any>(h);
          const tables = data?.['Data Table'] ?? [];
          if (!Array.isArray(tables)) continue;
          for (const t of tables) {
            const value = Number(t?.ref_value);
            if (!Number.isFinite(value)) continue;
            const unit = String(t?.unit ?? '').trim();
            const key = `${value}|${unit}`;
            if (!mapa.has(key)) mapa.set(key, { value, unit });
          }
        }
        this.valoresReferenciaDisponibles = Array.from(mapa.values()).sort(
          (a, b) => a.value - b.value || a.unit.localeCompare(b.unit, 'es')
        );
        this.cdr.detectChanges();
      },
      error: () => {
        this.valoresReferenciaDisponibles = [];
      },
    });
  }

  // ── Cargar la hoja existente ──
  private cargarHoja(id: number): void {
    this.cargando = true;
    this.cdr.detectChanges();

    this.hojaService.obtenerPorId(id).subscribe({
      next: async (h: DataSheet) => {
        const data = this.hojaService.parseData<any>(h);

        if (!this.tieneClavesU5Y6(data)) {
          this.cargando = false;
          this.cdr.detectChanges();

          await this.alert.confirm('Esta hoja no se puede editar');
          this.router.navigate(['/hoja-datos-admin']);
          return;
        }

        this.patronSeleccionadoId = String(h.equipment_id ?? '').trim();
        this.ptSeleccionado = String(h.pt ?? '').trim();

        // Cargar PTs disponibles y ref-values del patrón
        const patron = this.patrones.find((p) => p.id === this.patronSeleccionadoId);
        if (patron) {
          this.ptsDisponibles = patron.pts
            .map((ptId) => ({ pt: ptId, descripcion: this.descripcionPt(ptId) }))
            .sort((a, b) => a.pt.localeCompare(b.pt, 'es'));
        }
        this.cargarValoresReferencia(this.patronSeleccionadoId);

        // Parsear data['Data Table'] → DataTable[]
        const rawTables = data?.['Data Table'] ?? [];
        this.tablas = Array.isArray(rawTables)
          ? rawTables.map((t: any) => this.normalizarTabla(t))
          : [];

        if (this.tablas.length === 0) {
          this.agregarTabla();
        }

        this.cargando = false;
        this.cdr.detectChanges();
        this.alert.success(`Hoja #${id} cargada para edición.`, 'Listo');
      },
      error: (err) => {
        this.cargando = false;
        this.cdr.detectChanges();
        this.alert.error(
          err?.error?.message || 'No se pudo cargar la hoja de datos.',
          'Error al cargar'
        );
        this.router.navigate(['/hoja-datos-admin']);
      },
    });
  }

  private tieneClavesU5Y6(data: any): boolean {
    let parsed = data;

    if (typeof parsed === 'string') {
      try {
        parsed = JSON.parse(parsed);
      } catch {
        return false;
      }
    }

    const claveU = parsed?.clave_u;
    if (!claveU || typeof claveU !== 'object') {
      return false;
    }

    const keys = Array.isArray(claveU) ? claveU : Object.keys(claveU);
    return keys.includes('U5') && keys.includes('U6');
  }

  private normalizarTabla(t: any): DataTable {
    const columns: DataTableColumn[] = Array.isArray(t?.columns)
      ? t.columns.map((c: any) => ({
          key: String(c.key ?? ''),
          label: String(c.label ?? c.key ?? ''),
          unit: c.unit ? String(c.unit) : '',
          type: (c.type === 'string' ? 'string' : 'number') as 'number' | 'string',
        }))
      : [];

    const rows: DataTableRow[] = Array.isArray(t?.rows)
      ? t.rows.map((r: any) => {
          const row: DataTableRow = {};
          for (const c of columns) row[c.key] = r?.[c.key] ?? null;
          return row;
        })
      : [];

    // Detectar si el ref_value actual está entre las referencias disponibles
    const value = Number(t?.ref_value);
    const unit = String(t?.unit ?? '').trim();
    const existeRef = this.valoresReferenciaDisponibles.some(
      (r) => r.value === value
    );

    return {
      clave_u: String(t?.clave_u ?? CLAVE_U_FIJA),
      unit,
      ref_value: Number.isFinite(value) ? value : 0,
      ref_value_mode: existeRef ? 'existing' : 'new',
      comments: String(t?.comments ?? ''),
      columns: columns.length > 0
        ? columns
        : [{ key: 'col_1', label: 'Medido 1', unit, type: 'number' }],
      rows: rows.length > 0 ? rows : [{}],
    };
  }

  // ── Cambios de patrón/PT ──
  onPatronChange(): void {
    this.ptSeleccionado = '';
    this.ptsDisponibles = [];
    this.valoresReferenciaDisponibles = [];
    if (!this.patronSeleccionadoId) {
      this.cdr.detectChanges();
      return;
    }
    const patron = this.patrones.find((p) => p.id === this.patronSeleccionadoId);
    if (patron) {
      this.ptsDisponibles = patron.pts
        .map((ptId) => ({ pt: ptId, descripcion: this.descripcionPt(ptId) }))
        .sort((a, b) => a.pt.localeCompare(b.pt, 'es'));
    }
    this.cargarValoresReferencia(this.patronSeleccionadoId);
    this.cdr.detectChanges();
  }

  descripcionPt(ptId: string): string {
    if (!ptId) return '';
    return this.ptDescripcionPorId.get(ptId) ?? ptId;
  }

  // ── Tablas ──
  agregarTabla(): void {
    const col = this.crearColumnaVacia(1, '');
    const nueva: DataTable = {
      clave_u: CLAVE_U_FIJA,
      unit: '',
      ref_value: 0,
      ref_value_mode: 'existing',
      comments: '',
      columns: [col],
      rows: [this.crearFilaVacia([col])],
    };
    if (this.valoresReferenciaDisponibles.length > 0) {
      const menor = this.valoresReferenciaDisponibles[0];
      nueva.ref_value = menor.value;
      if (menor.unit) {
        nueva.unit = menor.unit;
        nueva.columns.forEach((c, idx) => {
          c.unit = menor.unit;
          c.label = `${menor.unit} Medido ${idx + 1}`;
        });
      }
    }
    this.tablas.push(nueva);
    this.cdr.detectChanges();
  }

  eliminarTabla(index: number): void {
    this.alert
      .confirm('¿Eliminar esta tabla?', 'Eliminar tabla', {
        type: 'warning',
        confirmText: 'Sí, eliminar',
        cancelText: 'Cancelar',
      })
      .then((ok) => {
        if (!ok) return;
        this.tablas.splice(index, 1);
        this.columnaRefPorTabla.delete(index);
        this.cdr.detectChanges();
      });
  }

  // ── Unidad de la tabla ──
  onUnidadTablaChange(tabla: DataTable): void {
    const base = tabla.unit || '';
    tabla.columns.forEach((c, idx) => {
      c.unit = base;
      c.label = base ? `${base} Medido ${idx + 1}` : `Medido ${idx + 1}`;
    });
    this.cdr.detectChanges();
  }

  // ── Columnas ──
  private crearColumnaVacia(n: number, unidad: string): DataTableColumn {
    return {
      key: this.generarKeyUnica(`col_${n}`),
      label: unidad ? `${unidad} Medido ${n}` : `Medido ${n}`,
      unit: unidad,
      type: 'number',
    };
  }

  private generarKeyUnica(base: string): string {
    const usadas = new Set<string>();
    for (const t of this.tablas) for (const c of t.columns) usadas.add(c.key);
    if (!usadas.has(base)) return base;
    let i = 1;
    while (usadas.has(`${base}_${i}`)) i++;
    return `${base}_${i}`;
  }

  private relabelColumnas(tabla: DataTable): void {
    const base = tabla.unit || '';
    tabla.columns.forEach((c, idx) => {
      c.label = base ? `${base} Medido ${idx + 1}` : `Medido ${idx + 1}`;
    });
  }

  async agregarColumna(tabla: DataTable): Promise<void> {
    const opciones = [
      { value: 'inicio', label: 'Al inicio (posición 0)' },
      ...tabla.columns.map((c, idx) => ({
        value: `despues_de:${c.key}`,
        label: `Después de Col ${idx + 1} (${c.label || c.key})`,
      })),
      { value: 'final', label: 'Al final' },
    ];

    const values = await this.alert.form({
      title: 'Agregar columna',
      message: 'Selecciona dónde quieres insertar la nueva columna.',
      type: 'info',
      confirmText: 'Agregar',
      cancelText: 'Cancelar',
      dismissible: true,
      size: 'md',
      form: {
        columns: 1,
        submitText: 'Agregar',
        validateOnSubmit: true,
        fields: [
          {
            name: 'posicion',
            label: 'Posición',
            type: 'select',
            required: true,
            options: opciones,
          },
        ],
      },
    });
    if (values === null) return;

    const posicion = String(values['posicion'] ?? 'final');
    let insertIndex = tabla.columns.length;
    if (posicion === 'inicio') insertIndex = 0;
    else if (posicion.startsWith('despues_de:')) {
      const refKey = posicion.slice('despues_de:'.length);
      const idx = tabla.columns.findIndex((c) => c.key === refKey);
      insertIndex = idx >= 0 ? idx + 1 : tabla.columns.length;
    }

    const nueva = this.crearColumnaVacia(insertIndex + 1, tabla.unit || '');
    tabla.columns.splice(insertIndex, 0, nueva);
    for (const row of tabla.rows) row[nueva.key] = null;

    this.relabelColumnas(tabla);
    this.cdr.detectChanges();
  }

  eliminarColumna(tabla: DataTable, colIndex: number): void {
    if (tabla.columns.length <= 1) {
      this.alert.warning('Debe quedar al menos una columna.', 'No permitido');
      return;
    }
    const [col] = tabla.columns.splice(colIndex, 1);
    if (!col) return;
    for (const row of tabla.rows) delete row[col.key];

    const ti = this.tablas.indexOf(tabla);
    if (ti >= 0 && this.columnaRefPorTabla.get(ti) === col.key) {
      this.columnaRefPorTabla.delete(ti);
    }

    this.relabelColumnas(tabla);
    this.cdr.detectChanges();
  }

  onKeyChange(
    tabla: DataTable,
    col: DataTableColumn,
    viejoKey: string,
    nuevoKeyRaw: string
  ): void {
    const nuevoKey = String(nuevoKeyRaw ?? '').trim();
    if (!nuevoKey) {
      this.alert.error('El key no puede estar vacío.', 'Key inválido');
      this.forzarRevertKey(col, viejoKey);
      return;
    }
    if (!/^[a-zA-Z0-9_]+$/.test(nuevoKey)) {
      this.alert.error(
        'El key solo puede contener letras, números y guión bajo.',
        'Key inválido'
      );
      this.forzarRevertKey(col, viejoKey);
      return;
    }
    if (nuevoKey === viejoKey) return;
    if (tabla.columns.some((c) => c !== col && c.key.trim() === nuevoKey)) {
      this.alert.error(
        `El key "${nuevoKey}" ya existe en esta tabla.`,
        'Key duplicado'
      );
      this.forzarRevertKey(col, viejoKey);
      return;
    }

    for (const row of tabla.rows) {
      row[nuevoKey] = row[viejoKey] ?? null;
      delete row[viejoKey];
    }
    col.key = nuevoKey;

    const ti = this.tablas.indexOf(tabla);
    if (ti >= 0 && this.columnaRefPorTabla.get(ti) === viejoKey) {
      this.columnaRefPorTabla.set(ti, nuevoKey);
    }

    this.cdr.detectChanges();
  }

  private forzarRevertKey(col: DataTableColumn, viejoKey: string): void {
    col.key = '__tmp__';
    this.cdr.detectChanges();
    col.key = viejoKey;
    this.cdr.detectChanges();
  }

  // ── Filas ──
  private crearFilaVacia(columns: DataTableColumn[]): DataTableRow {
    const row: DataTableRow = {};
    for (const c of columns) row[c.key] = null;
    return row;
  }

  agregarFila(tabla: DataTable): void {
    tabla.rows.push(this.crearFilaVacia(tabla.columns));
    this.cdr.detectChanges();
  }

  eliminarFila(tabla: DataTable, rowIndex: number): void {
    if (tabla.rows.length <= 1) {
      this.alert.warning('Debe quedar al menos una fila.', 'No permitido');
      return;
    }
    tabla.rows.splice(rowIndex, 1);
    this.cdr.detectChanges();
  }

  // ── Ref-value ──
  onRefModeChange(tabla: DataTable): void {
    if (tabla.ref_value_mode === 'new') {
      tabla.ref_value = 0;
    } else if (this.valoresReferenciaDisponibles.length > 0) {
      const menor = this.valoresReferenciaDisponibles[0];
      tabla.ref_value = menor.value;
      if (!tabla.unit && menor.unit) {
        tabla.unit = menor.unit;
        this.onUnidadTablaChange(tabla);
      }
    }
    this.cdr.detectChanges();
  }

  // ── Excel ──
  async abrirCargaExcel(tableIndex: number, columnIndex: number): Promise<void> {
    const table = this.tablas[tableIndex];
    if (!table) return;
    const col = table.columns[columnIndex];
    if (!col) return;

    const values = await this.alert.form({
      title: 'Carga desde Excel',
      message: `Pega los datos para la columna <b>"${col.label}"</b>.<br><small class="text-muted">Las filas se crearán automáticamente según la cantidad de datos.</small>`,
      type: 'info',
      confirmText: 'Procesar datos',
      cancelText: 'Cancelar',
      dismissible: true,
      size: 'md',
      form: {
        columns: 1,
        submitText: 'Procesar',
        validateOnSubmit: true,
        fields: [
          {
            name: 'tieneEncabezado',
            label: '¿Los datos incluyen encabezado?',
            type: 'select',
            required: true,
            options: [
              { value: 'si', label: 'Sí, la primera línea es el encabezado' },
              { value: 'no', label: 'No, todos son datos' },
            ],
          },
          {
            name: 'textoExcel',
            label: 'Datos de Excel',
            type: 'textarea',
            rows: 10,
            required: true,
            placeholder: 'Encabezado\nDato 1\nDato 2\nDato 3...',
          },
        ],
      },
    });
    if (values === null) return;

    const tieneEncabezado = String(values['tieneEncabezado'] ?? 'si') === 'si';
    const texto = String(values['textoExcel'] ?? '').trim();
    if (!texto) {
      this.alert.warning('No se recibió ningún texto para procesar.', 'Sin datos');
      return;
    }
    this.aplicarDatosExcel(table, col, texto, tieneEncabezado);
  }

  private aplicarDatosExcel(
    table: DataTable,
    col: DataTableColumn,
    textoRaw: string,
    tieneEncabezado: boolean
  ): void {
    const lineas = textoRaw
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l !== '');

    if (lineas.length === 0) {
      this.alert.warning('No se encontraron líneas válidas.', 'Sin datos');
      return;
    }

    const encabezado = tieneEncabezado ? lineas[0] : '';
    const datos = tieneEncabezado ? lineas.slice(1) : lineas;
    if (datos.length === 0) {
      this.alert.warning(
        'No hay datos para cargar (solo se recibió el encabezado).',
        'Sin datos'
      );
      return;
    }

    const convertir = (v: string): any => {
      if (col.type === 'number') return this.extraerNumeroDeTexto(v);
      return v;
    };

    while (table.rows.length < datos.length) {
      table.rows.push(this.crearFilaVacia(table.columns));
    }
    table.rows.forEach((row, idx) => {
      if (idx < datos.length) row[col.key] = convertir(datos[idx]);
    });

    if (tieneEncabezado && encabezado && encabezado !== col.label) {
      col.label = encabezado;
    }

    this.cdr.detectChanges();
    this.alert.success(
      `Se cargaron ${datos.length} dato(s) en la columna "${col.label}".` +
        (tieneEncabezado ? ` Encabezado: "${encabezado}".` : '') +
        ` Filas totales: ${table.rows.length}.`,
      'Datos cargados'
    );
  }

  private extraerNumeroDeTexto(valor: any): number | null {
    if (valor === null || valor === undefined) return null;
    if (typeof valor === 'number') return isNaN(valor) ? null : valor;
    let str = String(valor).trim();
    if (str === '') return null;
    str = str.replace(/,/g, '.');
    const match = str.match(/-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/);
    if (!match) return null;
    const num = Number(match[0]);
    return isNaN(num) ? null : num;
  }

  // ── Validaciones ──
  private validarFormulario(): string | null {
    if (!this.patronSeleccionadoId.trim()) return 'Selecciona un patrón.';
    if (!this.ptSeleccionado.trim()) return 'Selecciona un PT.';
    if (this.tablas.length === 0) return 'Agrega al menos una tabla.';
    for (let i = 0; i < this.tablas.length; i++) {
      const t = this.tablas[i];
      if (!t.unit.trim()) return `La tabla ${i + 1} no tiene unidad universal.`;
      if (t.columns.length === 0) return `La tabla ${i + 1} no tiene columnas.`;
      if (t.columns.some((c) => !c.label.trim())) {
        return `La tabla ${i + 1} tiene columnas sin etiqueta.`;
      }
      if (t.rows.length === 0) return `La tabla ${i + 1} no tiene filas.`;
    }
    return null;
  }

  /** Valida errores ±15%. Pide columna de referencia si hay ≥2 columnas. */
  private async validarErrores(): Promise<boolean> {
    const UMBRAL = 15;

    for (let ti = 0; ti < this.tablas.length; ti++) {
      const tabla = this.tablas[ti];

      let colRefKey = this.columnaRefPorTabla.get(ti);
      if (tabla.columns.length === 1) {
        colRefKey = tabla.columns[0].key;
        this.columnaRefPorTabla.set(ti, colRefKey);
      } else {
        const opciones = tabla.columns.map((c, idx) => ({
          value: c.key,
          label: `Col ${idx + 1} (${c.label || c.key})`,
        }));

        const values = await this.alert.form({
          title: `Tabla #${ti + 1}: columna de referencia`,
          message:
            'Selecciona la columna que se comparará contra el valor de referencia ' +
            `para calcular el error (máximo permitido: ${UMBRAL}%).`,
          type: 'info',
          confirmText: 'Validar',
          cancelText: 'Cancelar',
          dismissible: true,
          size: 'md',
          form: {
            columns: 1,
            submitText: 'Validar',
            validateOnSubmit: true,
            fields: [
              {
                name: 'colRef',
                label: 'Columna de referencia',
                type: 'select',
                required: true,
                options: opciones,
              },
            ],
          },
        });
        if (values === null) return false;
        colRefKey = String(values['colRef'] ?? '');
        this.columnaRefPorTabla.set(ti, colRefKey);
      }

      if (!colRefKey) {
        this.alert.error(
          `La tabla #${ti + 1} no tiene columna de referencia.`,
          'Validación'
        );
        return false;
      }

      const refValue = Number(tabla.ref_value);
      if (!Number.isFinite(refValue) || refValue === 0) {
        this.alert.error(
          `La tabla #${ti + 1} tiene un valor de referencia inválido (no puede ser 0).`,
          'Validación'
        );
        return false;
      }

      const filasFallidas: number[] = [];
      tabla.rows.forEach((row, ri) => {
        const valor = this.extraerNumeroDeTexto(row[colRefKey!]);
        if (valor === null) return;
        const errorPct = Math.abs((valor - refValue) / refValue) * 100;
        if (errorPct > UMBRAL) filasFallidas.push(ri + 1);
      });

      if (filasFallidas.length > 0) {
        this.alert.error(
          `Tabla #${ti + 1}: ${filasFallidas.length} fila(s) superan el ${UMBRAL}% ` +
            `de error (filas: ${filasFallidas.join(', ')}). ` +
            `El experimento se considera fallido y no se guardará.`,
          'Experimento fallido'
        );
        return false;
      }
    }
    return true;
  }

  // ── Serialización ──
  private buildDataSheet(): Record<string, any> {
    return {
      'Data Table': this.tablas.map((t) => ({
        clave_u: CLAVE_U_FIJA,
        unit: (t.unit || '').trim(),
        ref_value: Number(t.ref_value) || 0,
        comments: (t.comments || '').trim(),
        columns: t.columns.map((c) => {
          const col: any = { key: c.key, label: (c.label || '').trim() };
          const u = (c.unit || '').trim();
          if (u && u.toUpperCase() !== 'NA') col.unit = u;
          return col;
        }),
        rows: t.rows.map((r) => {
          const out: Record<string, any> = {};
          for (const c of t.columns) out[c.key] = r[c.key] ?? null;
          return out;
        }),
      })),
    };
  }

  // ── Guardar ──
  guardar(): void {
    if (this.hojaId == null) {
      this.alert.error('No hay hoja cargada para guardar.', 'Error');
      return;
    }

    const err = this.validarFormulario();
    if (err) {
      this.alert.warning(err, 'Validación');
      return;
    }
    void this.ejecutarGuardadoConValidacion();
  }

 private async ejecutarGuardadoConValidacion(): Promise<void> {
    const ok = await this.validarErrores();
    if (!ok) return;

    const dataSheet = this.buildDataSheet();

    // Mandar también equipment_id y pt para que el backend no los rechace
    const payload = {
      equipment_id: this.patronSeleccionadoId.trim(),
      pt: this.ptSeleccionado.trim(),
      data: dataSheet,
    } as unknown as DataSheetUpdate;

    this.guardando = true;
    this.cdr.detectChanges();

    this.hojaService.actualizar(this.hojaId!, payload).subscribe({
      next: () => {
        this.guardando = false;
        this.cdr.detectChanges();
        this.alert.success('Hoja de datos actualizada correctamente.', 'Éxito');
        this.router.navigate(['/hoja-datos-admin']);
      },
      error: (e) => {
        this.guardando = false;
        this.cdr.detectChanges();
        const msg =
          (e?.error && (e.error.message || e.error.detail)) ||
          e?.message ||
          'No se pudo guardar la hoja de datos.';
        this.alert.error(msg, 'Error al guardar');
      },
    });
  }

  // ── Utilidades ──
  async verJson(): Promise<void> {
    const data = this.buildDataSheet();
    const json = JSON.stringify(data, null, 2);
    console.groupCollapsed(
      `%c[edithojadatos] JSON actual`,
      'color:#0d6efd;font-weight:bold'
    );
    console.log(json);
    console.groupEnd();
    try {
      await navigator.clipboard.writeText(json);
      this.alert.success('JSON copiado al portapapeles.', 'Copiado');
    } catch {
      this.alert.info('Revisa el JSON en la consola.', 'Ver JSON');
    }
  }

  reiniciar(): void {
    this.alert
      .confirm(
        '¿Recargar la hoja desde el servidor? Se perderán los cambios no guardados.',
        'Recargar',
        { type: 'warning', confirmText: 'Sí, recargar', cancelText: 'Cancelar' }
      )
      .then((ok) => {
        if (!ok) return;
        if (this.hojaId != null) this.cargarHoja(this.hojaId);
      });
  }

  cancelar(): void {
    this.alert
      .confirm(
        '¿Salir sin guardar? Se perderán los cambios no guardados.',
        'Cancelar edición',
        { type: 'warning', confirmText: 'Sí, salir', cancelText: 'Quedarme' }
      )
      .then((ok) => {
        if (!ok) return;
        this.router.navigate(['/hoja-datos-admin']);
      });
  }
}

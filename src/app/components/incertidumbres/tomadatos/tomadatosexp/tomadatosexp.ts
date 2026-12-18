import {
  Component,
  OnInit,
  ChangeDetectorRef,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { PtService } from '../../../../services/database/external/pt.service';
import {
  EquipmentService,
  PatronCatalogoItem,
} from '../../../../services/database/external/equipment.service';
import { AlertService } from '../../../../services/core/alert.service';
import { CatalogoService } from '../../../../services/database/home/catalogo.service';
import { HojadatosService } from '../../../../services/database/home/hojadatos.service';
import {
  DataSheetCreate,
  DataSheet,
} from '../../../../models/hojadatos.models';

interface DataTableColumn {
  key: string;
  label: string;
  unit?: string;
  type: 'number' | 'string';
}

type DataTableRow = Record<string, string | number | null>;

interface DataTable {
  clave_u: any;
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



@Component({
  selector: 'app-toma-datos',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './tomadatosexp.html',
  styleUrl: './tomadatosexp.css',
})
export class Tomadatosexp implements OnInit {
  private ptService = inject(PtService);
  private equipmentService = inject(EquipmentService);
  private alert = inject(AlertService);
  private catalogoService = inject(CatalogoService);
  private hojaService = inject(HojadatosService);
  private cdr = inject(ChangeDetectorRef);

  // ── Estado ──
  cargando = false;
  guardando = false;

  patrones: PatronCatalogoItem[] = [];
  private ptDescripcionPorId = new Map<string, string>();

  patronSeleccionadoId = '';
  ptSeleccionado = '';
  ptsDisponibles: PtAsociado[] = [];

  tablas: DataTable[] = [];
  tablasColapsadas: Set<number> = new Set<number>();
  unidadesOpciones: UnidadOpcion[] = [];

  /** Valores de referencia disponibles (de hojas anteriores del mismo instrumento) */
  valoresReferenciaDisponibles: RefValueOpcion[] = [];

  private columnaRefPorTabla = new Map<number, string>();

  // ── Ciclo de vida ──
  async ngOnInit(): Promise<void> {
    if (this.tablas.length === 0) {
      this.agregarTabla();
    }
    await this.cargarTodoAsync();
    this.cargarUnidadesCatalogo();
  }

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
    this.equipmentService.getCatalogoPatrones().subscribe({
      next: (items: PatronCatalogoItem[]) => {
        this.patrones = items;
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
          opts.push({
            simbolo: s,
            nombre: info?.nombre?.trim() || s,
          });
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

        // ── NUEVO: aplicar el menor a las tablas existentes ──
        this.aplicarRefValuePorDefecto();

        this.cdr.detectChanges();
      },
      error: () => {
        this.valoresReferenciaDisponibles = [];
      },
    });
  }

  /**
 * Si hay valores de referencia disponibles, aplica el MENOR a todas las tablas
 * que estén en modo "existing" y que aún no tengan una selección válida.
 * Además, si la tabla no tiene unidad, la toma de la referencia elegida.
 */
private aplicarRefValuePorDefecto(): void {
    if (this.valoresReferenciaDisponibles.length === 0) return;

    const menor = this.valoresReferenciaDisponibles[0]; // ya viene ordenado asc

    for (const tabla of this.tablas) {
      if (tabla.ref_value_mode !== 'existing') continue;

      // ¿El ref_value actual está dentro de las opciones?
      const existe = this.valoresReferenciaDisponibles.some(
        (r) => r.value === tabla.ref_value
      );
      if (!existe) {
        tabla.ref_value = menor.value;
      }

      // Si la tabla no tiene unidad, tomar la de la referencia
      if (!tabla.unit && menor.unit) {
        tabla.unit = menor.unit;
        this.onUnidadTablaChange(tabla);
      }
    }
  }

  // ── Cambio de patrón/PT ──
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
      const colRef = {
        key: this.generarKeyUnica('referencia'),
        label: 'Referencia',
        unit: '',
        type: 'number' as const
      };

      const colMed = {
        key: this.generarKeyUnica('medido'),
        label: 'Medido',
        unit: '',
        type: 'number' as const
      };

      const nueva: DataTable = {
        clave_u: ['U5', 'U6', 'U8'],
        unit: '',
        ref_value: 0,
        ref_value_mode: 'existing',
        comments: '',
        columns: [colRef, colMed],
        rows: [this.crearFilaVacia([colRef, colMed])],
      };

      // Aplicar el menor ref_value si hay opciones disponibles
      if (this.valoresReferenciaDisponibles.length > 0) {
        const menor = this.valoresReferenciaDisponibles[0];
        nueva.ref_value = menor.value;
        if (menor.unit) {
          nueva.unit = menor.unit;
          nueva.columns.forEach((c) => {
            c.unit = menor.unit;
          });
        }
      }

      this.tablas.push(nueva);
      this.cdr.detectChanges();
    }

  async eliminarTabla(index: number): Promise<void> {
    if (this.tablas.length <= 1) return;
    if (index < 0 || index >= this.tablas.length) return;

    const tabla = this.tablas[index];
    const tieneDatos = tabla.rows?.some((fila) =>
      tabla.columns.some((col) => fila[col.key] !== null && fila[col.key] !== '')
    );

    if (tieneDatos) {
      const confirmado = await this.alert.confirm(
        `La Tabla #${index + 1} tiene datos capturados. ¿Deseas eliminarla de todos modos?`,
        'Confirmar eliminación',
        {
          type: 'warning',
          confirmText: 'Sí, eliminar',
          cancelText: 'Cancelar',
          dismissible: false,
        }
      );
      if (!confirmado) {
        this.alert.info('Eliminación cancelada.', 'Sin cambios');
        return;
      }
    }

    // Eliminar
    this.tablas.splice(index, 1);

    // Reindexar colapsadas
    const nuevoSet = new Set<number>();
    this.tablasColapsadas.forEach((i) => {
      if (i < index) nuevoSet.add(i);
      else if (i > index) nuevoSet.add(i - 1);
    });
    this.tablasColapsadas = nuevoSet;

    this.alert.success(`Tabla #${index + 1} eliminada.`, 'Tabla eliminada');
    this.cdr.detectChanges();
  }

  // ── Unidad de la tabla → renombra labels ──
  onUnidadTablaChange(tabla: DataTable): void {
    const base = tabla.unit || '';
    tabla.columns.forEach((c, idx) => {
      c.unit = base;
      //c.label = base ? `${base} Medido ${idx + 1}` : `Medido ${idx + 1}`;
    });
    this.cdr.detectChanges();
  }

  // ── Columnas ──
  private crearColumnaVacia(n: number, unidad: string): DataTableColumn {
    return {
      key: this.generarKeyUnica(`muestra_${n}`),
      label: `Medido ${n}`,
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

    let insertIndex: number;
    if (posicion === 'inicio') {
      insertIndex = 0;
    } else if (posicion === 'final') {
      insertIndex = tabla.columns.length;
    } else if (posicion.startsWith('despues_de:')) {
      const refKey = posicion.slice('despues_de:'.length);
      const idx = tabla.columns.findIndex((c) => c.key === refKey);
      insertIndex = idx >= 0 ? idx + 1 : tabla.columns.length;
    } else {
      insertIndex = tabla.columns.length;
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

    this.relabelColumnas(tabla);
    this.cdr.detectChanges();
  }

  /**
   * Edición manual del key. Valida unicidad dentro de la misma tabla.
   * Si es inválido, revierte visualmente.
   */
  onKeyChange(
    tabla: DataTable,
    col: DataTableColumn,
    viejoKey: string,
    nuevoKeyRaw: string
  ): void {
    const nuevoKey = String(nuevoKeyRaw ?? '').trim();

    // 1) No vacío
    if (!nuevoKey) {
      this.alert.error('El key no puede estar vacío.', 'Key inválido');
      this.forzarRevertKey(col, viejoKey);
      return;
    }

    // 2) Formato permitido
    if (!/^[a-zA-Z0-9_]+$/.test(nuevoKey)) {
      this.alert.error(
        'El key solo puede contener letras, números y guión bajo.',
        'Key inválido'
      );
      this.forzarRevertKey(col, viejoKey);
      return;
    }

    // 3) Sin cambios
    if (nuevoKey === viejoKey) return;

    // 4) Unicidad dentro de la misma tabla
    const duplicado = tabla.columns.find(
      (c) => c !== col && c.key.trim() === nuevoKey
    );
    if (duplicado) {
      this.alert.error(
        `El key "${nuevoKey}" ya existe en esta tabla.`,
        'Key duplicado'
      );
      this.forzarRevertKey(col, viejoKey);
      return;
    }

    // 5) Migrar valores
    for (const row of tabla.rows) {
      row[nuevoKey] = row[viejoKey] ?? null;
      delete row[viejoKey];
    }

    // 6) Aplicar
    col.key = nuevoKey;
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

  // ── Ref value ──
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

  onRefValueChange(tabla: DataTable, refValue: number | string): void {
    const v = Number(refValue);
    const opcion = this.valoresReferenciaDisponibles.find((r) => r.value === v);
    tabla.ref_value = v;
    if (opcion?.unit) {
      tabla.unit = opcion.unit;
      this.onUnidadTablaChange(tabla);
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

    // ── NUEVO: normalizar ancho de números ──
    let datosProcesados = datos;
    let huboNoNormalizables = false;

    if (col.type === 'number') {
      const { normalizados, huboNoNormalizables: flag } =
        this.normalizarAnchoNumerico(datos);
      datosProcesados = normalizados;
      huboNoNormalizables = flag;
    }

    // Se guarda como texto normalizado para conservar los ceros significativos.
    // (Si el backend exige number puro, convertir aquí con extraerNumeroDeTexto.)
    const convertir = (v: string): any => v;

    // Crear automáticamente las filas necesarias
    while (table.rows.length < datosProcesados.length) {
      table.rows.push(this.crearFilaVacia(table.columns));
    }

    // Llenar la columna en cada fila
    table.rows.forEach((row, idx) => {
      if (idx < datosProcesados.length) {
        row[col.key] = convertir(datosProcesados[idx]);
      }
    });

    if (tieneEncabezado && encabezado && encabezado !== col.label) {
      col.label = encabezado;
    }

    this.cdr.detectChanges();

    const msg =
      `Se cargaron ${datosProcesados.length} dato(s) en la columna "${col.label}".` +
      (tieneEncabezado ? ` Encabezado: "${encabezado}".` : '') +
      ` Filas totales: ${table.rows.length}.` +
      (huboNoNormalizables
        ? ' ⚠️ Algunos valores no se pudieron normalizar sin perder dígitos enteros.'
        : '');

    if (huboNoNormalizables) {
      this.alert.warning(msg, 'Datos cargados con advertencias');
    } else {
      this.alert.success(msg, 'Datos cargados');
    }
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

  private async validarErrores(): Promise<boolean> {
    const UMBRAL = 15; // %

    for (let ti = 0; ti < this.tablas.length; ti++) {
      const tabla = this.tablas[ti];

      // 1) Determinar columna de referencia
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

        if (values === null) return false; // usuario canceló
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

      // 2) Calcular errores fila por fila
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
        const raw = row[colRefKey!];
        const valor = this.extraerNumeroDeTexto(raw);
        if (valor === null) return; // fila vacía / no numérica → se ignora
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

  // ── Validación / serialización ──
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

  private buildDataSheet(): Record<string, any> {
    return {
      'Data Table': this.tablas.map((t) => ({
        clave_u: ['U5','U6', 'U8'],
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

  private normalizarAnchoNumerico(
    valores: string[]
  ): { normalizados: string[]; huboNoNormalizables: boolean } {
    const limpios = valores.map((v) => String(v ?? '').trim());

    // 1) Ancho objetivo = máximo de caracteres (el valor marcado con *)
    let anchoObjetivo = 0;
    for (const v of limpios) {
      if (v === '') continue;
      if (v.length > anchoObjetivo) anchoObjetivo = v.length;
    }

    if (anchoObjetivo === 0) {
      return { normalizados: limpios, huboNoNormalizables: false };
    }

    let huboNoNormalizables = false;

    const normalizados = limpios.map((original) => {
      if (original === '') return original;

      const signo = original.startsWith('-') ? '-' : '';
      const sinSigno = signo ? original.slice(1) : original;

      const tienePunto = sinSigno.includes('.');
      const [parteEnteraRaw, parteDecimalRaw = ''] = sinSigno.split('.');
      const parteEntera = parteEnteraRaw || '0';
      let parteDecimal = parteDecimalRaw;

      const anchoSinSigno = anchoObjetivo - signo.length;
      const actualSinSigno =
        parteEntera.length + (tienePunto ? 1 + parteDecimal.length : 0);

      // ── Caso 1: más corto → rellenar con ceros a la derecha ──
      if (actualSinSigno < anchoSinSigno) {
        const faltan = anchoSinSigno - actualSinSigno;
        if (tienePunto) {
          parteDecimal = parteDecimal + '0'.repeat(faltan);
        } else {
          // faltan incluye el punto, así que restamos 1 para los ceros
          const ceros = Math.max(0, faltan - 1);
          parteDecimal = '0'.repeat(ceros);
        }
        return signo + parteEntera + '.' + parteDecimal;
      }

      // ── Caso 2: más largo → recortar dígitos de la parte decimal ──
      if (actualSinSigno > anchoSinSigno) {
        const exceso = actualSinSigno - anchoSinSigno;
        if (parteDecimal.length >= exceso) {
          parteDecimal = parteDecimal.slice(0, parteDecimal.length - exceso);
          return parteDecimal.length === 0
            ? signo + parteEntera
            : signo + parteEntera + '.' + parteDecimal;
        }
        // No alcanza la parte decimal → no se puede normalizar sin perder
        // dígitos enteros. Se deja el original y se advierte.
        huboNoNormalizables = true;
        return original;
      }

      // ── Caso 3: mismo ancho → dejar tal cual ──
      return original;
    });

    return { normalizados, huboNoNormalizables };
  }

  // ── Guardar ──
 guardar(): void {
  const err = this.validarFormulario();
  if (err) {
    this.alert.warning(err, 'Validación');
    return;
  }

  // Validación de errores (puede abrir formularios modales)
  void this.ejecutarGuardadoConValidacion();
}

  private async ejecutarGuardadoConValidacion(): Promise<void> {
    const ok = await this.validarErrores();
    if (!ok) return;

    const dataSheet = this.buildDataSheet();
    const payload: DataSheetCreate = {
      equipment_id: this.patronSeleccionadoId.trim(),
      pt: this.ptSeleccionado.trim(),
      data: dataSheet,
    } as unknown as DataSheetCreate;

    this.guardando = true;
    this.cdr.detectChanges();

    this.hojaService.crear(payload).subscribe({
      next: (hoja: DataSheet) => {
        this.guardando = false;

        // ── LIMPIEZA POST-GUARDADO ──
        this.tablas = [];
        this.columnaRefPorTabla.clear();
        this.ptSeleccionado = '';
        // (mantener el patrón seleccionado para que el usuario pueda
        //  capturar otra hoja del mismo instrumento sin re-seleccionar)

        // Recargar valores de referencia para incluir los recién guardados
        if (this.patronSeleccionadoId) {
          this.cargarValoresReferencia(this.patronSeleccionadoId);
        }

        this.cdr.detectChanges();
        this.alert.success(
          `Hoja de datos guardada (ID ${hoja?.id ?? '?'}).`,
          'Éxito'
        );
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

  async verJson(): Promise<void> {
    const data = this.buildDataSheet();
    const json = JSON.stringify(data, null, 2);
    console.groupCollapsed(
      `%c[toma-datos] JSON actual`,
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
  //Control de las tablas
  toggleTabla(index: number): void {
    if (this.tablasColapsadas.has(index)) {
      this.tablasColapsadas.delete(index);
    } else {
      this.tablasColapsadas.add(index);
    }
  }

  /** ¿La tabla en el índice está colapsada? */
  estaColapsada(index: number): boolean {
    return this.tablasColapsadas.has(index);
  }

  /** Colapsa / expande todas las tablas */
  toggleTodas(): void {
    const todasColapsadas = this.tablas.length > 0 &&
      this.tablas.every((_, i) => this.tablasColapsadas.has(i));

    if (todasColapsadas) {
      this.tablasColapsadas.clear();
    } else {
      this.tablasColapsadas = new Set(this.tablas.map((_, i) => i));
    }
  }

  /** ¿Todas las tablas están colapsadas? (para el botón global) */
  get todasColapsadas(): boolean {
    return this.tablas.length > 0 &&
      this.tablas.every((_, i) => this.tablasColapsadas.has(i));
  }

  reiniciar(): void {
    this.alert
      .confirm(
        '¿Reiniciar el formulario? Se perderán los datos no guardados.',
        'Reiniciar',
        { type: 'warning', confirmText: 'Sí, reiniciar', cancelText: 'Cancelar' }
      )
      .then((ok) => {
        if (!ok) return;
        this.patronSeleccionadoId = '';
        this.ptSeleccionado = '';
        this.ptsDisponibles = [];
        this.tablas = [];
        this.valoresReferenciaDisponibles = [];
        this.cdr.detectChanges();
      });
  }
}

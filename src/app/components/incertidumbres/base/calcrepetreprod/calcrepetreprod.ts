import {
  ChangeDetectorRef,
  Component,
  OnInit,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { AlertService } from '../../../../services/core/alert.service';
import { HojadatosService } from '../../../../services/database/home/hojadatos.service';
import { EquipmentService } from '../../../../services/database/external/equipment.service';
import { IncCalService } from '../../../../services/calc/inc.cal.service';
import { IncaldbService } from '../../../../services/database/result/incaldb.service';
import { IncertidumbreService } from '../../../../services/database/home/incertidumbre.service';
import { DataSheet, DataSheetCreate } from '../../../../models/hojadatos.models';
import { UncertaintyOutput } from '../../../../models/inc.cal.models';

// ── Tipos locales ──
interface DataTableRaw {
  clave_u?: string;
  unit?: string;
  ref_value?: number;
  comments?: string;
  columns?: Array<{ key: string; label?: string; unit?: string }>;
  rows?: Array<Record<string, string | number | null>>;
}

interface ReferenciaOpcion {
  key: string;
  value: number;
  unit: string;
  label: string;
}

interface TablaCmc {
  hojaId: number;
  tablaIndex: number;
  clave_u: string;
  unit: string;
  ref_value: number;
  comments: string;
  columns: Array<{ key: string; label: string; unit?: string }>;
  rows: Array<Record<string, string | number | null>>;
  createdAt?: string | null;
}

interface SeleccionTabla {
  seleccionada: boolean;
  columnaLecturaKey: string;
}

interface ResultadoCalculo {
  unit: string;
  ref_value: number;
  nTablas: number;
  nPorColumna: number[];
  nMin: number;
  nMax: number;
  longitudesDistintas: boolean;
  rep: UncertaintyOutput | null;
  reprod: UncertaintyOutput | null;
  columnas: number[][];
  etiquetasColumnas: string[];
  mensaje?: string;
}

@Component({
  selector: 'app-calcrepetreprod',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './calcrepetreprod.html',
  styleUrl: './calcrepetreprod.css',
})
export class Calcrepetreprod implements OnInit {
  private readonly alert = inject(AlertService);
  private readonly hojasService = inject(HojadatosService);
  private readonly equipmentService = inject(EquipmentService);
  private readonly incCal = inject(IncCalService);
  private readonly incaldb = inject(IncaldbService);
  private readonly incertidumbreService = inject(IncertidumbreService);
  private readonly cdr = inject(ChangeDetectorRef);

  // ── Filtros ──
  equipmentIds: string[] = [];
  selectedEquipmentId = '';
  ptsDisponibles: string[] = [];
  selectedPt = '';
  referenciasDisponibles: ReferenciaOpcion[] = [];
  selectedRefKey = '';

  // ── Tablas ──
  tablas: TablaCmc[] = [];
  selecciones: SeleccionTabla[] = [];

  // ── Estado ──
  cargandoEquipos = false;
  cargandoPts = false;
  cargandoTablas = false;
  calculando = false;
  guardando = false;
  mostrarResultado = false;
  resultado: ResultadoCalculo | null = null;

  /** Flag para saber si el cálculo ya fue guardado */
  guardadoExitoso = false;

  /** Claves del catálogo `uncertainties` que usa este cálculo. */
  private readonly CLAVE_REPETIBILIDAD    = 'U5';
  private readonly CLAVE_REPRODUCIBILIDAD = 'U6';

  /** ID de la hoja creada tras el guardado (para no duplicar). */
  private hojaGuardadaId: number | null = null;

  private _todasLasTablas: TablaCmc[] = [];

  ngOnInit(): void {
    this.cargarEquipos();
  }

  // ── Carga de equipos ──
  private cargarEquipos(): void {
    this.cargandoEquipos = true;
    this.cdr.detectChanges();

    this.equipmentService.getPatronesCruzados().subscribe({
      next: (patrones) => {
        const ids = new Set<string>();
        for (const p of patrones ?? []) {
          const id = String(p?.id ?? '').trim();
          if (!id) continue;
          for (const part of id.split('+').map((s) => s.trim())) {
            if (part) ids.add(part);
          }
        }
        this.equipmentIds = Array.from(ids).sort((a, b) =>
          a.localeCompare(b, 'es')
        );
        this.cargandoEquipos = false;
        this.cdr.detectChanges();
      },
      error: () => {
        this.cargandoEquipos = false;
        this.cdr.detectChanges();
        this.alert.error('No se pudieron cargar los equipos.', 'Error');
      },
    });
  }

  onEquipmentChange(): void {
    this.resetSelectors();
    if (!this.selectedEquipmentId) return;
    this.cargarPtsDelEquipo();
  }

  private cargarPtsDelEquipo(): void {
    this.cargandoPts = true;
    this.cdr.detectChanges();

    this.hojasService.porEquipo(this.selectedEquipmentId).subscribe({
      next: (hojas: DataSheet[]) => {
        const pts = new Set<string>();
        for (const h of hojas ?? []) {
          const pt = String(h.pt ?? '').trim();
          if (pt) pts.add(pt);
        }
        this.ptsDisponibles = Array.from(pts).sort((a, b) =>
          a.localeCompare(b, 'es')
        );
        this.cargandoPts = false;
        this.cdr.detectChanges();
      },
      error: () => {
        this.cargandoPts = false;
        this.cdr.detectChanges();
        this.alert.error('No se pudieron cargar los PTs.', 'Error');
      },
    });
  }

  onPtChange(): void {
    this.resetSelectors(true);
    if (!this.selectedEquipmentId || !this.selectedPt) return;
    this.cargarHojasYReferencias();
  }

  private cargarHojasYReferencias(): void {
    this.cargandoTablas = true;
    this.cdr.detectChanges();

    this.hojasService
      .porEquipoPt(this.selectedEquipmentId, this.selectedPt)
      .subscribe({
        next: (hojas: DataSheet[]) => {
          const refMap = new Map<string, ReferenciaOpcion>();
          const tablas: TablaCmc[] = [];

          for (const h of hojas ?? []) {
            const data = this.hojasService.parseData<any>(h);
            const rawTables = data?.['Data Table'];
            if (!Array.isArray(rawTables)) continue;

            rawTables.forEach((t: DataTableRaw, idx: number) => {
              const value = Number(t?.ref_value);
              if (!Number.isFinite(value)) return;
              const unit = String(t?.unit ?? '').trim();
              const key = `${value}|${unit}`;
              if (!refMap.has(key)) {
                refMap.set(key, {
                  key,
                  value,
                  unit,
                  label: unit ? `${value} ${unit}` : `${value}`,
                });
              }
              tablas.push({
                hojaId: Number(h.id ?? 0),
                tablaIndex: idx,
                clave_u: String(t?.clave_u ?? ''),
                unit,
                ref_value: value,
                comments: String(t?.comments ?? ''),
                columns: (t?.columns ?? []).map((c) => ({
                  key: String(c.key ?? ''),
                  label: String(c.label ?? c.key ?? ''),
                  unit: c.unit ? String(c.unit) : '',
                })),
                rows: Array.isArray(t?.rows) ? t.rows : [],
                createdAt: (h as any)?.created_at ?? null,
              });
            });
          }

          this.referenciasDisponibles = Array.from(refMap.values()).sort(
            (a, b) =>
              a.value - b.value || a.unit.localeCompare(b.unit, 'es')
          );
          this._todasLasTablas = tablas;
          this.cargandoTablas = false;
          this.cdr.detectChanges();
        },
        error: () => {
          this.cargandoTablas = false;
          this.cdr.detectChanges();
          this.alert.error('No se pudieron cargar las hojas del PT.', 'Error');
        },
      });
  }

  onReferenciaChange(): void {
    this.tablas = [];
    this.selecciones = [];
    this.resultado = null;
    this.mostrarResultado = false;
    this.hojaGuardadaId = null;
    this.guardadoExitoso = false;

    if (!this.selectedRefKey) return;

    const [valStr, unit] = this.selectedRefKey.split('|');
    const refValue = Number(valStr);
    if (!Number.isFinite(refValue)) return;

    this.tablas = this._todasLasTablas.filter(
      (t) => t.ref_value === refValue && t.unit === unit
    );

    this.selecciones = this.tablas.map((t) => ({
      seleccionada: true,
      columnaLecturaKey: this.detectarColumnaLectura(t) ?? t.columns[0]?.key ?? '',
    }));

    this.cdr.detectChanges();
  }

  private resetSelectors(keepPt = false): void {
    if (!keepPt) {
      this.selectedPt = '';
      this.ptsDisponibles = [];
    }
    this.referenciasDisponibles = [];
    this.selectedRefKey = '';
    this.tablas = [];
    this.selecciones = [];
    this._todasLasTablas = [];
    this.resultado = null;
    this.mostrarResultado = false;
    this.hojaGuardadaId = null;
    this.guardadoExitoso = false;
    this.cdr.detectChanges();
  }

  private detectarColumnaLectura(t: TablaCmc): string | null {
    if (t.columns.length === 1) return t.columns[0].key;
    const candidata = t.columns.find((c) =>
      /lectura|reading|valor|value|medici[oó]n|measure|indicaci[oó]n|indication/i.test(
        `${c.key} ${c.label}`
      )
    );
    return candidata?.key ?? t.columns[0]?.key ?? null;
  }

  toggleTabla(i: number): void {
    if (!this.selecciones[i]) return;
    this.selecciones[i].seleccionada = !this.selecciones[i].seleccionada;
    this.cdr.detectChanges();
  }

  onColumnaChange(): void {
    this.cdr.detectChanges();
  }

  get todasSeleccionadas(): boolean {
    return (
      this.selecciones.length > 0 &&
      this.selecciones.every((s) => s.seleccionada)
    );
  }
  get nSeleccionadas(): number {
    return this.selecciones.filter((s) => s.seleccionada).length;
  }
  get puedeCalcular(): boolean {
    return this.nSeleccionadas >= 2 && !this.calculando && !this.guardando;
  }

  toggleTodas(): void {
    const nuevo = !this.todasSeleccionadas;
    for (const s of this.selecciones) s.seleccionada = nuevo;
    this.cdr.detectChanges();
  }

  get hayLongitudesDistintas(): boolean {
    const ns = this.selecciones
      .map((s, i) => (s.seleccionada ? this.tablas[i]?.rows.length ?? 0 : null))
      .filter((n): n is number => n !== null);
    if (ns.length < 2) return false;
    return new Set(ns).size > 1;
  }

  get rangoLongitudes(): { min: number; max: number } | null {
    const ns = this.selecciones
      .map((s, i) => (s.seleccionada ? this.tablas[i]?.rows.length ?? 0 : null))
      .filter((n): n is number => n !== null);
    if (ns.length < 2) return null;
    return { min: Math.min(...ns), max: Math.max(...ns) };
  }

  private extraerLecturas(t: TablaCmc, colKey: string): number[] {
    const out: number[] = [];
    for (const row of t.rows ?? []) {
      const v = row?.[colKey];
      if (v === null || v === undefined || String(v).trim() === '') continue;
      const n = this.parseNumero(v);
      if (Number.isFinite(n)) out.push(n);
    }
    return out;
  }

  private parseNumero(v: any): number {
    if (typeof v === 'number') return v;
    const s = String(v).trim().replace(',', '.');
    const m = s.match(/-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/);
    return m ? Number(m[0]) : NaN;
  }

  // ── Cálculo ──
  async calcular(): Promise<void> {
    const seleccionadas = this.tablas
      .map((t, i) => ({ t, sel: this.selecciones[i] }))
      .filter(({ sel }) => sel?.seleccionada);

    if (seleccionadas.length < 2) {
      this.alert.warning('Selecciona al menos 2 tablas.', 'Datos insuficientes');
      return;
    }

    const [valStr, unit] = this.selectedRefKey.split('|');
    const refValue = Number(valStr);
    if (!Number.isFinite(refValue) || refValue === 0) {
      this.alert.error('La referencia no es válida (no puede ser 0).', 'Error');
      return;
    }

    // Si hay longitudes distintas, preguntar antes de continuar
    if (this.hayLongitudesDistintas) {
      const rango = this.rangoLongitudes;
      const confirmado = await this.alert.confirm(
        `Las tablas seleccionadas tienen diferente cantidad de filas (n entre ${rango?.min} y ${rango?.max}). ` +
          `Esto puede afectar el cálculo de la repetibilidad y reproducibilidad. ¿Deseas continuar?`,
        'Longitudes distintas',
        {
          confirmText: 'Sí, continuar',
          cancelText: 'Cancelar',
          type: 'warning',
        }
      );
      if (!confirmado) return;
    }

    this.calculando = true;
    this.cdr.detectChanges();

    try {
      const columnas: { etiqueta: string; lecturas: number[] }[] = [];
      for (const { t, sel } of seleccionadas) {
        const colKey = sel.columnaLecturaKey;
        if (!colKey) continue;
        const lecturas = this.extraerLecturas(t, colKey);
        if (lecturas.length === 0) continue;
        columnas.push({
          etiqueta: `Hoja #${t.hojaId} · ${t.clave_u || 'tabla ' + (t.tablaIndex + 1)}`,
          lecturas,
        });
      }

      if (columnas.length < 2) {
        this.alert.warning('Se necesitan al menos 2 columnas con datos.', 'Datos insuficientes');
        return;
      }

      const columnasNumericas = columnas.map((c) =>
        c.lecturas.filter((v) => Number.isFinite(v))
      );

      const rep = this.incCal.calcularRepetibilidad({
        columnas: columnasNumericas,
        referencia: refValue,
      });
      const reprod = this.incCal.calcularReproducibilidad({
        columnas: columnasNumericas,
        referencia: refValue,
      });

      const ns = columnasNumericas.map((c) => c.length);
      const nMin = Math.min(...ns);
      const nMax = Math.max(...ns);
      const longitudesDistintas = nMin !== nMax;

      this.resultado = {
        unit,
        ref_value: refValue,
        nTablas: columnasNumericas.length,
        nPorColumna: ns,
        nMin,
        nMax,
        longitudesDistintas,
        rep,
        reprod,
        columnas: columnasNumericas,
        etiquetasColumnas: columnas.map((c) => c.etiqueta),
        mensaje: longitudesDistintas
          ? `Las columnas tienen longitudes distintas (n entre ${nMin} y ${nMax}). Esto puede afectar el cálculo del CMC.`
          : undefined,
      };
      this.mostrarResultado = true;
      this.hojaGuardadaId = null;
      this.guardadoExitoso = false;

      this.alert.success(
        `Cálculo completado: ${columnasNumericas.length} tablas.`,
        'Listo'
      );
    } catch (e: any) {
      this.alert.error(e?.message || 'Error en el cálculo.', 'Error');
    } finally {
      this.calculando = false;
      this.cdr.detectChanges();
    }
  }

  // ── Guardar ──
  async guardar(): Promise<void> {
    if (!this.resultado) {
      this.alert.warning('No hay resultado para guardar.', 'Sin datos');
      return;
    }
    if (this.guardando || this.guardadoExitoso) return;

    this.guardando = true;
    this.cdr.detectChanges();

    try {
      // 1) Resolver u_id del catálogo (U5 = repetibilidad, U6 = reproducibilidad)
      const repCatalog    = await this.obtenerIncertidumbrePorClave('U5');
      const reprodCatalog = await this.obtenerIncertidumbrePorClave('U6');

      // 2) Recolectar las hojas que aportaron columnas al cálculo
      const hojasUsadas = new Set<number>();
      this.tablas.forEach((t, i) => {
        if (this.selecciones[i]?.seleccionada) {
          hojasUsadas.add(t.hojaId);
        }
      });

      if (hojasUsadas.size === 0) {
        throw new Error('No hay hojas seleccionadas para vincular el resultado.');
      }

      // 3) Crear las filas en cal_uncertainty (una por incertidumbre)
      const repCU = await this.incaldb.crearCalUncertainty({
        u_id: repCatalog.id,
        equipment_id: this.selectedEquipmentId,
        pt: this.selectedPt,
        uncertainty: this.resultado.rep!.uncertainty,
        dof: this.resultado.rep!.dof,
        dof_inf: false,
        obsolete: false,
      });

      const reprodCU = await this.incaldb.crearCalUncertainty({
        u_id: reprodCatalog.id,
        equipment_id: this.selectedEquipmentId,
        pt: this.selectedPt,
        uncertainty: this.resultado.reprod!.uncertainty,
        dof: this.resultado.reprod!.dof,
        dof_inf: false,
        obsolete: false,
      });

      // 4) Vincular cada incertidumbre a cada hoja usada
      // ── Guardar U5 (Repetibilidad) ──
      for (const hojaId of hojasUsadas) {
        await this.incaldb.guardarResultado(
          repCU.id,
          hojaId,
          repCatalog.id,
          'repetibilidad' as any,
          this.resultado.rep!
        );
      }

      // ── Guardar U6 (Reproducibilidad) ──
      for (const hojaId of hojasUsadas) {
        await this.incaldb.guardarResultado(
          reprodCU.id,
          hojaId,
          reprodCatalog.id,
          'reproducibilidad' as any,
          this.resultado.reprod!
        );
      }

      this.guardadoExitoso = true;

      this.alert.success(
        `Resultado guardado: ${hojasUsadas.size} vínculo(s) por incertidumbre. ` +
          `u_rep=${this.resultado.rep!.uncertainty.toExponential(3)}, ` +
          `u_reprod=${this.resultado.reprod!.uncertainty.toExponential(3)}.`,
        'Guardado'
      );

      console.log('[calcrepetreprod] Guardado OK', {
        hojas: Array.from(hojasUsadas),
        cal_uncertainty: [repCU, reprodCU],
      });
    } catch (e: any) {
      console.error('[calcrepetreprod] Error al guardar', e);
      this.alert.error(
        e?.message || 'No se pudo guardar el resultado.',
        'Error al guardar'
      );
    } finally {
      this.guardando = false;
      this.cdr.detectChanges();
    }
  }

  /** Resuelve una incertidumbre del catálogo por clave. */
  private obtenerIncertidumbrePorClave(clave: string): Promise<{ id: number }> {
    return new Promise((resolve, reject) => {
      this.incertidumbreService.obtenerPorClave(clave).subscribe({
        next: (res) => {
          if (res?.ok && res.data) resolve({ id: Number(res.data.id) });
          else reject(new Error(`Incertidumbre "${clave}" no encontrada.`));
        },
        error: (err) => {
          reject(
            new Error(
              `Error consultando incertidumbre "${clave}": ${err?.message ?? 'error'}`
            )
          );
        },
      });
    });
  }

  /** Crea la hoja con el detalle del cálculo en `data`. */
  private crearHojaConDetalle(): Promise<number> {
    const data = {
      tipo: 'rep_reprod',
      referencia: {
        value: this.resultado!.ref_value,
        unit: this.resultado!.unit,
      },
      repetibilidad: this.resultado!.rep,
      reproducibilidad: this.resultado!.reprod,
      columnas: this.resultado!.columnas,
      etiquetas_columnas: this.resultado!.etiquetasColumnas,
      n_por_columna: this.resultado!.nPorColumna,
      longitudes_distintas: this.resultado!.longitudesDistintas,
    };

    const payload = {
      equipment_id: this.selectedEquipmentId,
      pt: this.selectedPt,
      data,
    } as unknown as DataSheetCreate;

    return new Promise((resolve, reject) => {
      this.hojasService.crear(payload).subscribe({
        next: (hoja: DataSheet) => {
          if (hoja?.id == null) {
            reject(new Error('La hoja creada no devolvió ID.'));
            return;
          }
          resolve(Number(hoja.id));
        },
        error: (err) => {
          reject(
            new Error(
              err?.error?.message ||
                err?.message ||
                'No se pudo crear la hoja de datos.'
            )
          );
        },
      });
    });
  }

  // ── Exportar CSV ──
  exportarExcel(): void {
    if (!this.resultado) {
      this.alert.warning('No hay resultado para exportar.', 'Sin datos');
      return;
    }
    const r = this.resultado;
    const lineas: string[] = [];
    const sep = ',';
    const esc = (s: any) => {
      const str = String(s ?? '');
      return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
    };
    const row = (arr: any[]) => lineas.push(arr.map(esc).join(sep));

    row(['Fila', ...r.etiquetasColumnas]);
    for (let f = 0; f < r.nMax; f++) {
      const fila: any[] = [f + 1];
      for (const col of r.columnas) {
        fila.push(f < col.length ? this.fmt(col[f]) : '');
      }
      row(fila);
    }
    lineas.push('');
    row(['Resumen']);
    row(['Equipo', this.selectedEquipmentId]);
    row(['PT', this.selectedPt]);
    row(['Referencia', r.ref_value]);
    row(['Unidad', r.unit]);
    row(['Tablas', r.nTablas]);
    row(['n por columna', r.nPorColumna.join(' | ')]);
    row(['n mínimo', r.nMin]);
    row(['n máximo', r.nMax]);
    row(['Longitudes distintas', r.longitudesDistintas ? 'Sí' : 'No']);
    lineas.push('');
    row(['Repetibilidad']);
    row(['u', this.fmt(r.rep?.uncertainty ?? 0)]);
    row(['dof', this.fmt(r.rep?.dof ?? 0)]);
    lineas.push('');
    row(['Reproducibilidad']);
    row(['u', this.fmt(r.reprod?.uncertainty ?? 0)]);
    row(['dof', this.fmt(r.reprod?.dof ?? 0)]);

    const csv = '\uFEFF' + lineas.join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeRef = `${r.ref_value}${r.unit ? r.unit : ''}`.replace(/[^\w.-]/g, '_');
    a.download = `RepRod_${this.selectedEquipmentId}_${this.selectedPt}_${safeRef}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    this.alert.success('CSV generado.', 'Exportado');
  }

  private fmt(n: number): string {
    if (!Number.isFinite(n)) return '';
    return Math.abs(n) < 1e-3 ? n.toExponential(6) : n.toFixed(6).replace(/\.?0+$/, '');
  }

  /** Formatea número a máximo 4 decimales (sin ceros finales). */
  fmt4(n: number | null | undefined): string {
    if (n == null || !Number.isFinite(n)) return '—';
    if (Math.abs(n) >= 1e-3) {
      return n.toFixed(4).replace(/\.?0+$/, '');
    }
    return n.toExponential(4);
  }

  filasParaTabla(r: ResultadoCalculo): number[] {
    return Array.from({ length: r.nMax }, (_, i) => i);
  }
}

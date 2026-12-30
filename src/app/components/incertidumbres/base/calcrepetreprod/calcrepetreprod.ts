import {
  ChangeDetectorRef,
  Component,
  OnInit,
  signal,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';

import { AlertService } from '../../../../services/core/alert.service';
import { HojadatosService } from '../../../../services/database/home/hojadatos.service';
import { EquipmentService } from '../../../../services/database/external/equipment.service';
import { IncCalService } from '../../../../services/calc/inc.cal.service';
import {
  CalUncertainty,
  IncaldbService,
} from '../../../../services/database/result/incaldb.service';
import { IncertidumbreService } from '../../../../services/database/home/incertidumbre.service';
import { DataSheet } from '../../../../models/hojadatos.models';
import { UncertaintyOutput } from '../../../../models/inc.cal.models';
import { fmtSig2 } from '../../../../models/r.stats.util';
import { CertService } from '../../../../services/database/home/cert.service';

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
  fechaHoja?: string;
  createdBy?: string;
}

interface SeleccionTabla {
  seleccionada: boolean;
  columnaMedidaKey: string;      // dut
  columnaReferenciaKey: string;  // ref
}

interface DatosOperador {
  etiqueta: string;
  usuario: string;
  columnaMedidaKey: string;
  columnaReferenciaKey: string;
  dut: number[];
  ref: number[];
  /** Texto original tal como se capturó/almacenó (conserva ceros) */
  dutTexto: string[];
  refTexto: string[];
  absolutos: number[];
  porcentuales: number[];
  valoresFormateados: string[];
}

interface CifraPorValor {
  valor: number;
  cifraSignificativa: number;
  digitosResolucion: number;
  decimales: number;
}

interface ResolucionDetalle {
  cifraSignificativaMax: number;
  digitosResolucion: number;
  cifrasPorValor: CifraPorValor[];
  hayCifrasDistintas: boolean;
  valoresFormateados: string[];
  uncertainty: number; // u = res/(2√3)
}

interface ResultadoCalculo {
  unit: string;
  ref_value: number;
  resolution?: number;
  nTablas: number;
  nPorColumna: number[];
  nMin: number;
  nMax: number;
  longitudesDistintas: boolean;

  erroresAbsolutosPorOperador: number[][];
  erroresPorcentualesPorOperador: number[][];
  datosPorOperador: DatosOperador[];

  repAbs: UncertaintyOutput;
  repPct: UncertaintyOutput;
  reprodAbs: UncertaintyOutput;
  reprodPct: UncertaintyOutput;

  resolucionDetalle: ResolucionDetalle;

  etiquetasColumnas: string[];
  usuariosColumnas: string[];
  mensaje?: string;
}

interface EquipoOpcion {
  id: string;
  nombre: string;
}

interface CatalogoIncertidumbre {
  id?: number;
  clave: string;
  name: string;
  type?: string;
  distribution?: string;
}

interface CalculoSeleccionable {
  key: 'repAbs' | 'repPct' | 'reprodAbs' | 'reprodPct' | 'resolucionAbs' | 'resolucionPct';
  label: string;
  unit: string;
  uncertainty: number;
  dof: number;
  dofInf: boolean;
  seleccionado: boolean;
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
  private readonly cert = inject(CertService);



  // ── Filtros ──
  equipmentIds: EquipoOpcion[] = [];
  selectedEquipmentId = '';
  ptsDisponibles: string[] = [];
  selectedPt = '';
  referenciasDisponibles: ReferenciaOpcion[] = [];
  selectedRefKey = '';
  sinHojasParaPt = false;
  resolution : number = 0;

  // ── Calibración del patrón ──
  mesesCalibracionPatron: number | null = null;
  calibracionPatron: string | null = null;
  proximaCalibracionPatron: string | null = null;
  cargandoCalibracionPatron = false;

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
  guardadoExitoso = false;

  // ── Selección de cálculos para guardar ──
  calculosSeleccionables: CalculoSeleccionable[] = [];

  private readonly CLAVE_REPETIBILIDAD    = 'U5';
  private readonly CLAVE_REPRODUCIBILIDAD = 'U6';
  private readonly CLAVE_RESOLUCION       = 'U8';

  private hojaGuardadaId: number | null = null;
  private _todasLasTablas: TablaCmc[] = [];

  private readonly catalogoFallback: Record<string, CatalogoIncertidumbre> = {
    [this.CLAVE_REPETIBILIDAD]: {
      clave: this.CLAVE_REPETIBILIDAD,
      name: 'Repetibilidad Intralaboratorio',
      type: 'TIPO A',
      distribution: 'NORMAL',
    },
    [this.CLAVE_REPRODUCIBILIDAD]: {
      clave: this.CLAVE_REPRODUCIBILIDAD,
      name: 'Reproducibilidad Intralaboratorio',
      type: 'TIPO A',
      distribution: 'NORMAL',
    },
    [this.CLAVE_RESOLUCION]: {
      clave: this.CLAVE_RESOLUCION,
      name: 'Resolución del Patrón de Referencia',
      type: 'TIPO B',
      distribution: 'RECTANGULAR',
    },
  };

  private catalogoIncertidumbres: Record<string, CatalogoIncertidumbre> = {
    ...this.catalogoFallback,
  };

  ngOnInit(): void {
    this.cargarEquipos();
  }

  // ── Getters de selección de cálculos ──
  get nCalculosSeleccionados(): number {
    return this.calculosSeleccionables.filter((c) => c.seleccionado).length;
  }

  get puedeGuardarSeleccionados(): boolean {
    return (
      !this.guardando &&
      !this.guardadoExitoso &&
      this.nCalculosSeleccionados > 0
    );
  }

  // ── Carga de equipos ──
  private cargarEquipos(): void {
    this.cargandoEquipos = true;
    this.cdr.detectChanges();

    this.equipmentService.getCatalogoPatrones().subscribe({
      next: (patrones) => {
        this.equipmentIds = (patrones ?? [])
          .map((p) => ({
            id: String(p.id ?? '').trim(),
            nombre: String(p.name ?? '').trim(),
          }))
          .filter((e) => e.id)
          .sort((a, b) => a.id.localeCompare(b.id, 'es'));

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

  private cargarResolution(equipmentId: string): void {
    //const equipmentId = '810-0000+620-0000';
    this.cert.obtenerResoluciones(equipmentId).subscribe({
      next: (res) => {
        console.log(`Resoluciones del ${equipmentId}: `, res);

        const data = Array.isArray(res?.data) ? res.data : [];

        // 1. Array vacío -> no existen certificados asociados
        if (data.length === 0) {
          this.resolution = 0;
          this.alert.warning(
            `No existen certificados de calibración asociados a este equipamiento (${this.selectedEquipmentId}).`,
            'Sin certificados'
          );
          return;
        }

        // Extrae y convierte a número las resoluciones entregadas por el back
        const resoluciones = data
          .map((item: { resolution?: string | number }) => Number(item?.resolution))
          .filter((val: number) => Number.isFinite(val));

        if (resoluciones.length === 0) {
          this.resolution = 0;
          this.alert.warning(
            `No existen certificados de calibración asociados a este equipamiento (${this.selectedEquipmentId}).`,
            'Sin certificados'
          );
          return;
        }

        // Calcula frecuencia y resolución que más se repite
        const conteo = new Map<number, number>();
        let maxFrecuencia = 0;
        let masRepetida = resoluciones[0];

        for (const valor of resoluciones) {
          const freq = (conteo.get(valor) ?? 0) + 1;
          conteo.set(valor, freq);

          if (freq > maxFrecuencia) {
            maxFrecuencia = freq;
            masRepetida = valor;
          }
        }

        this.resolution = masRepetida;

        // 2. Valida que todos los números sean iguales
        const primera = resoluciones[0];
        const todasIguales = resoluciones.every((valor: any) => valor === primera);

        if (!todasIguales) {
          this.alert.warning(
            `Hay inconsistencias en las resoluciones almacenadas para el equipamiento "${this.selectedEquipmentId}". Se asignó ${masRepetida}.`,
            'Inconsistencias en resoluciones'
          );
        }
      },
      error: (error) => {
        console.log('No se pudieron cargar las resoluciones', error);
      }
    });
  }

  onEquipmentChange(): void {
    this.resetSelectors();
    this.mesesCalibracionPatron = null;
    this.calibracionPatron = null;
    this.proximaCalibracionPatron = null;
    if (!this.selectedEquipmentId) return;
    this.cargarPtsDelEquipo();
    this.cargarCalibracionPatron();
  }

  // ── Calibración del patrón ──
  private cargarCalibracionPatron(): void {
    if (!this.selectedEquipmentId) return;

    this.cargandoCalibracionPatron = true;
    this.cdr.detectChanges();

    this.equipmentService.getCatalogoPatrones().subscribe({
      next: (patrones) => {
        const item = (patrones ?? []).find(
          (p) => String(p.id).trim() === this.selectedEquipmentId
        );
        this.mesesCalibracionPatron = item?.months_calibration ?? null;
        this.calibracionPatron = item?.calibration_date ?? null;
        this.proximaCalibracionPatron = item?.next_calibration ?? null;
        this.cargandoCalibracionPatron = false;
        this.cdr.detectChanges();
      },
      error: () => {
        this.mesesCalibracionPatron = null;
        this.calibracionPatron = null;
        this.proximaCalibracionPatron = null;
        this.cargandoCalibracionPatron = false;
        this.cdr.detectChanges();
      },
    });
  }

  get estadoCalibracionPatron(): 'ok' | 'proximo' | 'vencido' | 'sin-datos' {
    if (this.mesesCalibracionPatron == null || !this.proximaCalibracionPatron) {
      return 'sin-datos';
    }
    const hoy = new Date();
    const prox = new Date(this.proximaCalibracionPatron);
    if (Number.isNaN(prox.getTime())) return 'sin-datos';
    const dias = Math.ceil((prox.getTime() - hoy.getTime()) / 86400000);
    if (dias < 0) return 'vencido';
    if (dias <= 30) return 'proximo';
    return 'ok';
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
    this.sinHojasParaPt = false;
    this.cdr.detectChanges();

    this.hojasService
      .porEquipoPt(this.selectedEquipmentId, this.selectedPt)
      .subscribe({
        next: (hojas: DataSheet[]) => {
          if (!hojas || hojas.length === 0) {
            this.referenciasDisponibles = [];
            this._todasLasTablas = [];
            this.tablas = [];
            this.selecciones = [];
            this.sinHojasParaPt = true;
            this.cargandoTablas = false;
            this.cdr.detectChanges();

            this.alert.warning(
              `El equipo "${this.selectedEquipmentId}" no tiene hojas de datos registradas para el PT "${this.selectedPt}".`,
              'Sin hojas de datos'
            );
            return;
          }

          const refMap = new Map<string, ReferenciaOpcion>();
          const tablas: TablaCmc[] = [];

          for (const h of hojas) {
            const rawFecha =
              (h as any)?.created_at ??
              (h as any)?.createdAt ??
              (h as any)?.fecha ??
              null;

            const createdBy = String((h as any)?.created_by ?? '').trim();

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
                createdAt: rawFecha ? String(rawFecha) : null,
                fechaHoja: this.formatearFechaHoja(rawFecha),
                createdBy: createdBy || '—',
              });
            });
          }

          if (tablas.length === 0 || refMap.size === 0) {
            this.referenciasDisponibles = [];
            this._todasLasTablas = [];
            this.tablas = [];
            this.selecciones = [];
            this.sinHojasParaPt = true;
            this.cargandoTablas = false;
            this.cdr.detectChanges();

            this.alert.warning(
              `El PT "${this.selectedPt}" del equipo "${this.selectedEquipmentId}" tiene hojas registradas, pero ninguna tabla contiene un valor de referencia (ref_value) válido.`,
              'Sin tablas válidas'
            );
            return;
          }

          this.referenciasDisponibles = Array.from(refMap.values()).sort(
            (a, b) =>
              a.value - b.value || a.unit.localeCompare(b.unit, 'es')
          );
          this._todasLasTablas = tablas;
          this.sinHojasParaPt = false;
          this.cargandoTablas = false;
          this.cdr.detectChanges();
        },
        error: () => {
          this.sinHojasParaPt = true;
          this.cargandoTablas = false;
          this.cdr.detectChanges();
          this.alert.error(
            'No se pudieron cargar las hojas del PT.',
            'Error de carga'
          );
        },
      });
  }

  formatearFechaHoja(valor: unknown): string {
    if (!valor) return '—';
    const d = new Date(String(valor));
    if (Number.isNaN(d.getTime())) return String(valor);
    return d.toLocaleDateString('es-MX', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  }

  onReferenciaChange(): void {
    this.tablas = [];
    this.selecciones = [];
    this.resultado = null;
    this.mostrarResultado = false;
    this.hojaGuardadaId = null;
    this.guardadoExitoso = false;
    this.calculosSeleccionables = [];

    if (!this.selectedRefKey) return;

    const [valStr, unit] = this.selectedRefKey.split('|');
    const refValue = Number(valStr);
    if (!Number.isFinite(refValue)) return;

    this.tablas = this._todasLasTablas.filter(
      (t) => t.ref_value === refValue && t.unit === unit
    );

    this.selecciones = this.tablas.map((t) => ({
      seleccionada: true,
      columnaMedidaKey: this.detectarColumnaMedida(t) ?? '',
      columnaReferenciaKey: this.detectarColumnaReferencia(t) ?? '',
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
    this.calculosSeleccionables = [];
    this.sinHojasParaPt = false;
    this.cdr.detectChanges();
  }

  // ── Detección automática de columnas ──
  private detectarColumnaMedida(t: TablaCmc): string | null {
    if (t.columns.length === 0) return null;
    const exacta = t.columns.find((c) => c.key === 'medido');
    if (exacta) return exacta.key;
    const contiene = t.columns.find((c) => c.key.toLowerCase().includes('medido'));
    if (contiene) return contiene.key;
    return t.columns[1]?.key ?? t.columns[0]?.key ?? null;
  }

  private detectarColumnaReferencia(t: TablaCmc): string | null {
    if (t.columns.length === 0) return null;
    const exacta = t.columns.find((c) => c.key === 'referencia');
    if (exacta) return exacta.key;
    const contiene = t.columns.find((c) => c.key.toLowerCase().includes('referencia'));
    if (contiene) return contiene.key;
    return t.columns[0]?.key ?? null;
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
    if (this.calculando || this.guardando) return false;
    if (this.nSeleccionadas < 2) return false;
    return this.selecciones.some(
      (s) => s.seleccionada && s.columnaMedidaKey && s.columnaReferenciaKey
    );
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

  private extraerPares(
    t: TablaCmc,
    colMedida: string,
    colRef: string
  ): { dut: number[]; ref: number[]; dutTexto: string[]; refTexto: string[] } {
    const dut: number[] = [];
    const ref: number[] = [];
    const dutTexto: string[] = [];
    const refTexto: string[] = [];

    for (const row of t.rows ?? []) {
      const vM = row?.[colMedida];
      const vR = row?.[colRef];
      if (vM === null || vM === undefined || String(vM).trim() === '') continue;
      if (vR === null || vR === undefined || String(vR).trim() === '') continue;

      const nMedida = this.parseNumero(vM);
      const nRef = this.parseNumero(vR);

      if (Number.isFinite(nMedida) && Number.isFinite(nRef)) {
        dut.push(nMedida);
        ref.push(nRef);
        // Guardamos el texto original (trim) para conservar los ceros
        dutTexto.push(String(vM).trim());
        refTexto.push(String(vR).trim());
      }
    }
    return { dut, ref, dutTexto, refTexto };
  }

  private parseNumero(v: any): number {
    if (typeof v === 'number') return v;
    const s = String(v).trim().replace(',', '.');
    const m = s.match(/-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/);
    return m ? Number(m[0]) : NaN;
  }

  // ── Cifras significativas y resolución ──
  private cifraSignificativaDeTexto(texto: string): {
    cifraSignificativa: number;
    decimales: number;
  } {
    const s = String(texto ?? '').trim().replace(',', '.');
    if (!s) return { cifraSignificativa: 1, decimales: 0 };

    // Notación científica: "1.23e-4" → decimales efectivos = -exp + decimales de la mantisa
    const mExp = s.match(/^[+-]?(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/);
    if (mExp) {
      const decMantisa = mExp[2]?.length ?? 0;
      const exp = parseInt(mExp[3], 10);
      const decimales = Math.max(0, decMantisa - exp);
      return {
        cifraSignificativa: decimales === 0 ? 1 : Math.pow(10, -decimales),
        decimales,
      };
    }

    // Número normal: contar decimales después del punto
    const idx = s.indexOf('.');
    const decimales = idx >= 0 ? s.length - idx - 1 : 0;
    return {
      cifraSignificativa: decimales === 0 ? 1 : Math.pow(10, -decimales),
      decimales,
    };
  }

  private contarDigitosResolucion(valor: number, decimales: number): number {
    const abs = Math.abs(valor);
    const enteros = abs >= 1 ? Math.floor(Math.log10(abs)) + 1 : 1;
    const total = enteros + decimales;
    // El último dígito es incierto → medio dígito
    return decimales > 0 ? total - 0.5 : total + 0.5;
  }


  private construirResolucionDetalle(
    datosPorOperador: DatosOperador[]
  ): ResolucionDetalle {
    const cifrasPorValor: CifraPorValor[] = [];

    for (const d of datosPorOperador) {
      for (let i = 0; i < d.dut.length; i++) {
        const v = d.dut[i];
        if (!Number.isFinite(v)) continue;
        // ← AQUÍ: usar el TEXTO original, no el número
        const texto = d.dutTexto[i] ?? String(v);
        const { cifraSignificativa, decimales } =
          this.cifraSignificativaDeTexto(texto);
        const digitosResolucion = this.contarDigitosResolucion(v, decimales);
        cifrasPorValor.push({
          valor: v,
          cifraSignificativa,
          digitosResolucion,
          decimales,
        });
      }
    }

    if (cifrasPorValor.length === 0) {
      throw new Error(
        'No hay valores medidos válidos para calcular la resolución.'
      );
    }

    const cifraSignificativaMax = Math.max(
      ...cifrasPorValor.map((c) => c.cifraSignificativa)
    );

    const cifrasUnicas = new Set(
      cifrasPorValor.map((c) => c.cifraSignificativa)
    );
    const hayCifrasDistintas = cifrasUnicas.size > 1;

    const digitosResolucion = cifrasPorValor[0].digitosResolucion;

    // Formatear todos los valores con la MISMA cantidad de decimales
    const decimalesMax =
      cifraSignificativaMax >= 1
        ? 0
        : Math.round(-Math.log10(cifraSignificativaMax));
    const valoresFormateados = cifrasPorValor.map((c) =>
      c.valor.toFixed(decimalesMax)
    );

    const uncertainty = cifraSignificativaMax / (2 * Math.sqrt(3));

    console.log(
      '[calcrepetreprod] Arreglo temporal de cifras significativas y resolución:',
      {
        cifrasPorValor,
        minSignifDigit: cifraSignificativaMax,
        resolucion: cifraSignificativaMax,
        digitosResolucion,
        hayCifrasDistintas,
        uncertainty,
      }
    );

    return {
      cifraSignificativaMax,
      digitosResolucion,
      cifrasPorValor,
      hayCifrasDistintas,
      valoresFormateados,
      uncertainty,
    };
  }

  // ── Cálculo ──
  private sanitizarDof(
    dofRaw: number,
    esResolucion: boolean
  ): { dof: number; dofInf: boolean } {
    const MAX_DOF = 99999999999999.999999; // 14 enteros + 6 decimales
    const DECIMALES = 6;

    // 1) Resolución: siempre infinitos grados de libertad
    if (esResolucion) {
      return { dof: 0, dofInf: true };
    }

    // 2) Infinity / NaN → infinitos grados de libertad
    if (!Number.isFinite(dofRaw)) {
      return { dof: 0, dofInf: true };
    }

    // 3) Cero o negativo → infinitos grados de libertad
    if (dofRaw <= 0) {
      return { dof: 0, dofInf: true };
    }

    // 4) Finito > 0 → conservar con 6 decimales, clampeado al máximo
    let dof = Math.min(dofRaw, MAX_DOF);
    dof = Math.round(dof * 10 ** DECIMALES) / 10 ** DECIMALES;

    return { dof, dofInf: false };
  }

  async calcular(): Promise<void> {
    const seleccionadas = this.tablas
      .map((t, i) => ({ t, sel: this.selecciones[i] }))
      .filter(({ sel }) => sel?.seleccionada);

    if (seleccionadas.length < 2) {
      console.warn('[calcrepetreprod] Decisión: cálculo cancelado — menos de 2 tablas seleccionadas.', {
        seleccionadas: seleccionadas.length,
      });
      this.alert.warning(
        'Selecciona al menos 2 tablas para calcular repetibilidad y reproducibilidad.',
        'Mala configuración del cálculo'
      );
      return;
    }

    const [valStr, unit] = (this.selectedRefKey || '').split('|');
    const refValue = Number(valStr);
    if (!this.selectedRefKey || !Number.isFinite(refValue) || refValue === 0) {
      console.warn('[calcrepetreprod] Decisión: cálculo cancelado — referencia inválida o cero.', {
        selectedRefKey: this.selectedRefKey,
        refValue,
      });
      this.alert.error(
        'La referencia seleccionada no es válida o es cero.',
        'Mala configuración del cálculo'
      );
      return;
    }

    const etiquetasColumnas: string[] = [];
    const usuariosColumnas: string[] = [];
    const erroresAbsolutos: number[][] = [];
    const erroresPorcentuales: number[][] = [];
    const datosPorOperador: DatosOperador[] = [];

    for (const { t, sel } of seleccionadas) {
      if (!sel?.columnaMedidaKey || !sel?.columnaReferenciaKey) {
        console.warn('[calcrepetreprod] Decisión: cálculo cancelado — faltan columnas en hoja.', {
          hojaId: t.hojaId,
          columnaMedidaKey: sel?.columnaMedidaKey,
          columnaReferenciaKey: sel?.columnaReferenciaKey,
        });
        this.alert.error(
          `La hoja #${t.hojaId} necesita columna de medida y de referencia.`,
          'Mala configuración del cálculo'
        );
        return;
      }

      const { dut, ref, dutTexto, refTexto } = this.extraerPares(
        t,
        sel.columnaMedidaKey,
        sel.columnaReferenciaKey
      );

      if (dut.length < 2) {
        console.warn('[calcrepetreprod] Decisión: cálculo cancelado — menos de 2 pares válidos.', {
          hojaId: t.hojaId,
          paresValidos: dut.length,
        });
        this.alert.error(
          `La hoja #${t.hojaId} tiene menos de 2 pares válidos (medida, referencia) en las columnas seleccionadas.`,
          'Mala configuración del cálculo'
        );
        return;
      }

      const abs = dut.map((d, i) => d - ref[i]);
      const pct = dut.map((d, i) =>
        ref[i] !== 0 ? (100 * (d - ref[i])) / Math.abs(ref[i]) : NaN
      );

      const absValidos = abs.filter(Number.isFinite);
      const pctValidos = pct.filter(Number.isFinite);

      if (absValidos.length < 2) {
        console.warn('[calcrepetreprod] Decisión: cálculo cancelado — errores absolutos insuficientes.', {
          hojaId: t.hojaId,
          absValidos: absValidos.length,
        });
        this.alert.error(
          `La hoja #${t.hojaId} no tiene suficientes errores válidos para repetibilidad.`,
          'Mala configuración del cálculo'
        );
        return;
      }

      erroresAbsolutos.push(absValidos);
      erroresPorcentuales.push(pctValidos);

      const etiqueta = `Hoja: ${t.hojaId} ${t.clave_u || 'tabla ' + (t.tablaIndex + 1)}`;
      const usuario =
        t.createdBy && t.createdBy.trim() ? t.createdBy.trim() : '—';

      etiquetasColumnas.push(etiqueta);
      usuariosColumnas.push(usuario);

      datosPorOperador.push({
        etiqueta,
        usuario,
        columnaMedidaKey: sel.columnaMedidaKey,
        columnaReferenciaKey: sel.columnaReferenciaKey,
        dut: dut.slice(),
        ref: ref.slice(),
        dutTexto: dutTexto.slice(),
        refTexto: refTexto.slice(),
        absolutos: abs.slice(),
        porcentuales: pct.slice(),
        valoresFormateados: [],
      });
    }

    if (erroresAbsolutos.length < 2) {
      console.warn('[calcrepetreprod] Decisión: cálculo cancelado — menos de 2 columnas válidas.', {
        columnasValidas: erroresAbsolutos.length,
      });
      this.alert.error(
        'Se requieren al menos 2 columnas válidas con datos numéricos.',
        'Mala configuración del cálculo'
      );
      return;
    }

    if (this.hayLongitudesDistintas) {
      const rango = this.rangoLongitudes;
      console.log('[calcrepetreprod] Decisión: longitudes distintas detectadas, solicitando confirmación.', {
        rango,
      });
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
      console.log('[calcrepetreprod] Decisión: respuesta a longitudes distintas.', {
        confirmado,
      });
      if (!confirmado) return;
    }

    this.calculando = true;
    this.cdr.detectChanges();

    try {
      // ── 1) Resolución temporal (cifras significativas + u = res/(2√3)) ──
      const resolucionDetalle =
        this.construirResolucionDetalle(datosPorOperador);

      const digitosValidos = (resolucionDetalle.cifrasPorValor || [])
        .map((c: { digitosResolucion?: number | string | null }) =>
          Number(c?.digitosResolucion)
        )
        .filter((n: number) => Number.isFinite(n));

      if (digitosValidos.length === 0) {
        throw new Error(
          'No se pudieron obtener digitosResolucion válidos en el detalle temporal.'
        );
      }

      const digitosUnicos = Array.from(new Set(digitosValidos)).sort((a, b) => a - b);
      const resolucionTemporal = digitosUnicos[0]; // Prioridad: el más pequeño

      if (digitosUnicos.length > 1) {
        console.warn('[calcrepetreprod] digitosResolucion distintos en arreglo temporal.', {
          digitosUnicos,
          resolucionTemporal,
        });
        this.alert.warning(
          `Se detectaron distintos digitosResolucion en los datos (${digitosUnicos.join(', ')}). ` +
            `Se priorizará el más pequeño: ${resolucionTemporal}.`,
          'Resoluciones distintas en datos'
        );
      }

      // Asignar resolución prioritaria del arreglo temporal
      this.resolution = resolucionTemporal;

      // Consultar resoluciones almacenadas en backend y validar consistencia
      const equipmentId = (this.selectedEquipmentId || '').trim();
      let resolucionesBackend: number[] = [];
      let hayCertificados = false;

      if (equipmentId) {
        try {
          const resBack: any = await firstValueFrom(
            this.cert.obtenerResoluciones(equipmentId)
          );
          const dataBack = Array.isArray(resBack?.data) ? resBack.data : [];

          if (dataBack.length === 0) {
            this.alert.warning(
              `No existen certificados de calibración asociados a este equipamiento (${equipmentId}).`,
              'Sin certificados'
            );
          } else {
            hayCertificados = true;
            resolucionesBackend = dataBack
              .map((item: { resolution?: string | number }) => Number(item?.resolution))
              .filter((v: number) => Number.isFinite(v));
          }
        } catch (err) {
          console.error('[calcrepetreprod] Error al consultar resoluciones del backend:', err);
          this.alert.warning(
            'No se pudieron consultar las resoluciones almacenadas en el servidor.',
            'Advertencia de consulta'
          );
        }
      }

      const backendInconsistente =
        hayCertificados &&
        resolucionesBackend.length > 0 &&
        !resolucionesBackend.every((v) => v === resolucionTemporal);

      if (backendInconsistente) {
        this.alert.warning(
          `Hay inconsistencias en las resoluciones almacenadas para el equipamiento "${equipmentId}".`,
          'Inconsistencias en resoluciones'
        );

        const confirmarActualizacion = await this.alert.confirm(
          `La resolución prioritaria del cálculo es ${resolucionTemporal}. ` +
            `¿Deseas actualizar el resto de resoluciones guardadas en los certificados del equipo "${equipmentId}"?`,
          'Actualizar resoluciones',
          {
            type: 'question',
            confirmText: 'Actualizar certificados',
            cancelText: 'Mantener actuales',
            dismissible: false,
          }
        );

        if (confirmarActualizacion) {
          try {
            const respUpdate: any = await firstValueFrom(
              this.cert.actualizarResolucion(equipmentId, resolucionTemporal)
            );

            if (respUpdate?.ok === false) {
              this.alert.warning(
                respUpdate?.message ?? 'No se pudieron actualizar las resoluciones.',
                'Actualización incompleta'
              );
            } else {
              this.alert.success(
                `Resoluciones actualizadas a ${resolucionTemporal} para el equipo "${equipmentId}".`,
                'Resoluciones actualizadas'
              );
            }
          } catch (err: any) {
            console.error('[calcrepetreprod] Error al actualizar resoluciones:', err);
            const msg =
              err?.status === 404
                ? `No se encontró el equipo "${equipmentId}".`
                : (err?.error?.message ?? 'Error interno al actualizar las resoluciones.');
            this.alert.error(msg, 'Error al actualizar');
          }

          // Si el usuario confirmó, entra en la modificación de la incertidumbre
          if (typeof (this as any).modificarIncertidumbre === 'function') {
            await (this as any).modificarIncertidumbre(resolucionTemporal);
          } else if (typeof (this as any).actualizarIncertidumbrePorResolucion === 'function') {
            await (this as any).actualizarIncertidumbrePorResolucion(resolucionTemporal);
          }
        }
      }

      if (resolucionDetalle.hayCifrasDistintas) {
        const distintas = Array.from(
          new Set(
            resolucionDetalle.cifrasPorValor.map((c) => c.cifraSignificativa)
          )
        ).sort((a, b) => a - b);
        console.log('[calcrepetreprod] Decisión: cifras significativas distintas en detalle.', {
          distintas,
          cifraSignificativaMax: resolucionDetalle.cifraSignificativaMax,
        });
        this.alert.warning(
          `Se detectaron diferentes cifras significativas en los valores medidos ` +
            `(${distintas.join(', ')}). Se usará la cifra significativa más grande: ` +
            `${resolucionDetalle.cifraSignificativaMax}.`,
          'Cifras significativas distintas'
        );
      }

      // ── 2) Repetibilidad / Reproducibilidad (ANOVA) ──
      const dutPorOperador: Record<string, number[]> = {};
      const refPorOperador: Record<string, number[]> = {};

      datosPorOperador.forEach((d, i) => {
        const key = `op_${i}_${(d.etiqueta || 'tabla').replace(/\s+/g, '_')}`;
        dutPorOperador[key] = d.dut.slice();
        refPorOperador[key] = d.ref.slice();
      });

      const repAbs = this.incCal.calcularAnova(
        dutPorOperador,
        refPorOperador,
        false,
        'repetibilidad'
      );
      const repPct = this.incCal.calcularAnova(
        dutPorOperador,
        refPorOperador,
        true,
        'repetibilidad'
      );
      const reprodAbs = this.incCal.calcularAnova(
        dutPorOperador,
        refPorOperador,
        false,
        'reproducibilidad'
      );
      const reprodPct = this.incCal.calcularAnova(
        dutPorOperador,
        refPorOperador,
        true,
        'reproducibilidad'
      );

      // ── 3) Resolución vía servicio (absolutos + regla por cifras significativas) ──
      const medidasValidas = datosPorOperador
        .flatMap((d) => d.dut)
        .filter(Number.isFinite);

      if (medidasValidas.length === 0) {
        throw new Error(
          'No hay datos medidos válidos para calcular la resolución.'
        );
      }

      const valoresAbsolutos = medidasValidas.map((v) => Math.abs(v));
      const cifrasUnicas = Array.from(
        new Set(
          (resolucionDetalle.cifrasPorValor || [])
            .map((c) => c.cifraSignificativa)
            .filter(Number.isFinite)
        )
      ).sort((a, b) => a - b);

      const hayVariasCifras = cifrasUnicas.length >= 2;
      const cifraSeleccionada = hayVariasCifras
        ? cifrasUnicas[cifrasUnicas.length - 1]
        : (cifrasUnicas[0] ?? resolucionDetalle.cifraSignificativaMax);

      const valMin = Math.min(...valoresAbsolutos);
      const valPromedio =
        valoresAbsolutos.reduce((acc, v) => acc + v, 0) / valoresAbsolutos.length;
      const valorReferenciaResolucion = hayVariasCifras ? valMin : valPromedio;

      const resolucionInput = {
        minSignifDigit: cifraSeleccionada,
      };

      // En unidad: esPorcentaje = false
      const resolucion = this.incCal.calcularResolucion(
        resolucionInput,
        0,
        false
      );
      // En porcentaje: esPorcentaje = true, valRef = mínimo o promedio absoluto según cifras
      const resolucionPct = this.incCal.calcularResolucion(
        resolucionInput,
        valorReferenciaResolucion,
        true
      );

      // Aplicar valores formateados por operador
      let cursor = 0;
      for (const d of datosPorOperador) {
        d.valoresFormateados = resolucionDetalle.valoresFormateados.slice(
          cursor,
          cursor + d.dut.length
        );
        cursor += d.dut.length;
      }

      const ns = erroresAbsolutos.map((c) => c.length);
      const nMin = Math.min(...ns);
      const nMax = Math.max(...ns);
      const longitudesDistintas = nMin !== nMax;

      this.resultado = {
        unit,
        ref_value: refValue,
        resolution: resolucionTemporal,
        nTablas: erroresAbsolutos.length,
        nPorColumna: ns,
        nMin,
        nMax,
        longitudesDistintas,
        erroresAbsolutosPorOperador: erroresAbsolutos,
        erroresPorcentualesPorOperador: erroresPorcentuales,
        datosPorOperador,
        repAbs,
        repPct,
        reprodAbs,
        reprodPct,
        resolucionDetalle: {
          ...resolucionDetalle,
          uncertainty: resolucion.uncertainty,
        },
        etiquetasColumnas,
        usuariosColumnas,
        mensaje: longitudesDistintas
          ? `Las columnas tienen longitudes distintas (n entre ${nMin} y ${nMax}). Esto puede afectar el cálculo del CMC.`
          : undefined,
      };

      // ── 4) Construir los cálculos seleccionables ──
      const repAbsDof = this.sanitizarDof(repAbs.dof, false);
      const repPctDof = this.sanitizarDof(repPct.dof, false);
      const reprodAbsDof = this.sanitizarDof(reprodAbs.dof, false);
      const reprodPctDof = this.sanitizarDof(reprodPct.dof, false);
      const resolDof = this.sanitizarDof(resolucion.dof, true);
      const resolPctDof = this.sanitizarDof(resolucionPct.dof, true);

      this.calculosSeleccionables = [
        {
          key: 'repAbs',
          label: this.construirLabelIncertidumbre(
            this.CLAVE_REPETIBILIDAD,
            'absoluta'
          ),
          unit,
          uncertainty: repAbs.uncertainty,
          dof: repAbsDof.dof,
          dofInf: repAbsDof.dofInf,
          seleccionado: true,
        },
        {
          key: 'repPct',
          label: this.construirLabelIncertidumbre(
            this.CLAVE_REPETIBILIDAD,
            'porcentual'
          ),
          unit: '%',
          uncertainty: repPct.uncertainty,
          dof: repPctDof.dof,
          dofInf: repPctDof.dofInf,
          seleccionado: true,
        },
        {
          key: 'reprodAbs',
          label: this.construirLabelIncertidumbre(
            this.CLAVE_REPRODUCIBILIDAD,
            'absoluta'
          ),
          unit,
          uncertainty: reprodAbs.uncertainty,
          dof: reprodAbsDof.dof,
          dofInf: reprodAbsDof.dofInf,
          seleccionado: true,
        },
        {
          key: 'reprodPct',
          label: this.construirLabelIncertidumbre(
            this.CLAVE_REPRODUCIBILIDAD,
            'porcentual'
          ),
          unit: '%',
          uncertainty: reprodPct.uncertainty,
          dof: reprodPctDof.dof,
          dofInf: reprodPctDof.dofInf,
          seleccionado: true,
        },
        {
          key: 'resolucionAbs',
          label: this.construirLabelIncertidumbre(
            this.CLAVE_RESOLUCION,
            'absoluta',
            true
          ),
          unit,
          uncertainty: resolucion.uncertainty,
          dof: resolDof.dof,
          dofInf: resolDof.dofInf,
          seleccionado: true,
        },
        {
          key: 'resolucionPct',
          label: this.construirLabelIncertidumbre(
            this.CLAVE_RESOLUCION,
            'porcentual',
            true
          ),
          unit: '%',
          uncertainty: resolucionPct.uncertainty,
          dof: resolPctDof.dof,
          dofInf: resolPctDof.dofInf,
          seleccionado: true,
        },
      ];

      this.mostrarResultado = true;
      this.hojaGuardadaId = null;
      this.guardadoExitoso = false;

      this.alert.success(
        `Cálculo completado: ${erroresAbsolutos.length} tablas (${this.calculosSeleccionables.length} incertidumbres).`,
        'Listo'
      );
    } catch (e: any) {
      console.error('[calcrepetreprod] Decisión: error durante el cálculo.', e);
      this.alert.error(
        `Mala configuración del cálculo: ${e?.message || 'error en el cálculo.'}`,
        'Mala configuración del cálculo'
      );
    } finally {
      this.calculando = false;
      this.cdr.detectChanges();
    }
  }

  // ── Guardar (solo cálculos seleccionados) ──
  async guardar(): Promise<void> {
    if (!this.resultado) {
      this.alert.warning('No hay resultado para guardar.', 'Sin datos');
      return;
    }
    if (this.guardando || this.guardadoExitoso) return;

    const seleccionados = this.calculosSeleccionables.filter(
      (c) => c.seleccionado
    );
    if (seleccionados.length === 0) {
      this.alert.warning(
        'Selecciona al menos un cálculo para guardar.',
        'Sin selección'
      );
      return;
    }

    this.guardando = true;
    this.cdr.detectChanges();

    try {
      // ── Catálogos necesarios ──
      const catalogoMap: Record<
        string,
        { id: number; obsolete: boolean; clave: string; name?: string }
      > = {};
      const clavesNecesarias = new Set<string>();

      for (const c of seleccionados) {
        if (c.key === 'repAbs' || c.key === 'repPct') {
          clavesNecesarias.add(this.CLAVE_REPETIBILIDAD);
        } else if (c.key === 'reprodAbs' || c.key === 'reprodPct') {
          clavesNecesarias.add(this.CLAVE_REPRODUCIBILIDAD);
        } else if (c.key === 'resolucionAbs' || c.key === 'resolucionPct') {
          clavesNecesarias.add(this.CLAVE_RESOLUCION);
        }
      }

      for (const clave of clavesNecesarias) {
        catalogoMap[clave] = await this.obtenerIncertidumbrePorClave(clave);
      }

      // ── Filtrar seleccionados cuya incertidumbre (u_id) esté obsoleta ──
      const omitidosPorObsoleta: Array<{
        key: string;
        label: string;
        clave: string;
        nombre?: string;
      }> = [];

      const seleccionadosValidos: CalculoSeleccionable[] = [];

      for (const c of seleccionados) {
        let clave: string;
        if (c.key === 'repAbs' || c.key === 'repPct') {
          clave = this.CLAVE_REPETIBILIDAD;
        } else if (c.key === 'reprodAbs' || c.key === 'reprodPct') {
          clave = this.CLAVE_REPRODUCIBILIDAD;
        } else if (c.key === 'resolucionAbs' || c.key === 'resolucionPct') {
          clave = this.CLAVE_RESOLUCION;
        } else {
          throw new Error(`Clave de cálculo no soportada: ${c.key}`);
        }

        const cat = catalogoMap[clave];
        if (cat?.obsolete) {
          omitidosPorObsoleta.push({
            key: c.key,
            label: c.label,
            clave: cat.clave ?? clave,
            nombre: cat.name,
          });
          continue;
        }
        seleccionadosValidos.push(c);
      }

      if (seleccionadosValidos.length === 0) {
        const detalle = omitidosPorObsoleta
          .map((o) => `${o.clave}${o.nombre ? ` (${o.nombre})` : ''}`)
          .join(', ');
        this.alert.warning(
          `No se guardó ningún cálculo: todas las incertidumbres seleccionadas están marcadas como obsoletas en el catálogo [${detalle}].`,
          'Incertidumbre obsoleta'
        );
        return;
      }

      // ── Hojas usadas ──
      const hojasUsadas = new Set<number>();
      this.tablas.forEach((t, i) => {
        if (this.selecciones[i]?.seleccionada && t.hojaId != null) {
          const hojaId = Number(t.hojaId);
          if (Number.isFinite(hojaId) && hojaId > 0) hojasUsadas.add(hojaId);
        }
      });

      if (hojasUsadas.size === 0) {
        throw new Error('No hay hojas seleccionadas para vincular el resultado.');
      }

      const dataSheetIds = Array.from(hojasUsadas).sort((a, b) => a - b);

      // ── Crear registros (solo los no obsoletos) ──
      const creados: CalUncertainty[] = [];
      try {
        for (const c of seleccionadosValidos) {
          let u_id: number;
          if (c.key === 'repAbs' || c.key === 'repPct') {
            u_id = catalogoMap[this.CLAVE_REPETIBILIDAD].id;
          } else if (c.key === 'reprodAbs' || c.key === 'reprodPct') {
            u_id = catalogoMap[this.CLAVE_REPRODUCIBILIDAD].id;
          } else if (c.key === 'resolucionAbs' || c.key === 'resolucionPct') {
            u_id = catalogoMap[this.CLAVE_RESOLUCION].id;
          } else {
            throw new Error(`Clave de cálculo no soportada: ${c.key}`);
          }

          creados.push(
            await this.incaldb.crearCalUncertaintyConHojas({
              u_id,
              equipment_id: this.selectedEquipmentId,
              pt: this.selectedPt,
              uncertainty: c.uncertainty,
              dof: c.dof,
              unit: c.unit,
              dof_inf: c.dofInf,
              obsolete: false,
              data_sheet_ids: dataSheetIds,
            })
          );
        }
      } catch (errParcial) {
        for (const c of creados) {
          await this.incaldb.eliminarCalUncertainty(c.id).catch(() => null);
        }
        throw errParcial;
      }

      this.guardadoExitoso = true;

      // ── Mensaje de éxito con detalle de lo guardado ──
      const resumenGuardados = seleccionadosValidos
        .map(
          (c) =>
            `${c.label} (u=${c.uncertainty.toExponential(3)}${
              c.dofInf ? ', dof=∞' : `, dof=${c.dof}`
            })`
        )
        .join('; ');

      this.alert.success(
        `Guardados ${creados.length} cálculo(s): ${resumenGuardados}.`,
        'Guardado'
      );

      // ── Warning si se omitieron cálculos por incertidumbre obsoleta ──
      if (omitidosPorObsoleta.length > 0) {
        const detalle = omitidosPorObsoleta
          .map(
            (o) =>
              `${o.label} → catálogo ${o.clave}${o.nombre ? ` (${o.nombre})` : ''} marcado como OBSOLETO`
          )
          .join('; ');

        this.alert.warning(
          `Se omitieron ${omitidosPorObsoleta.length} cálculo(s) porque su incertidumbre está marcada como obsoleta en el catálogo: ${detalle}. ` +
            `Los ${creados.length} cálculo(s) restantes sí se guardaron.`,
          'Incertidumbre obsoleta'
        );
      }

      console.log('[calcrepetreprod] Guardado OK', {
        hojas: dataSheetIds,
        guardados: seleccionadosValidos.map((c) => ({
          key: c.key,
          label: c.label,
          u: c.uncertainty,
          dof: c.dof,
          dof_inf: c.dofInf,
        })),
        omitidos_por_obsoleta: omitidosPorObsoleta,
        cal_uncertainty: creados,
      });
    } catch (e: any) {
      if (e?.status === 409 || e?.error?.code === 'DUPLICATE_CALC_SET') {
        this.alert.info(
          'El cálculo ya está guardado para este mismo conjunto de hojas.',
          'Cálculo ya guardado'
        );
        return;
      }

      console.error('[calcrepetreprod] Error al guardar', e);
      const detalleBackend =
        e?.error?.message ||
        e?.error?.error ||
        this.incaldb.ultimoError() ||
        e?.message ||
        'No se pudo guardar el resultado.';
      this.alert.error(detalleBackend, 'Error al guardar');
    } finally {
      this.guardando = false;
      this.cdr.detectChanges();
    }
  }

  private modificarResoluciones(resolution: number): void {
    const equipmentId = this.selectedEquipmentId?.trim();

    if (!equipmentId) {
      this.alert.warning(
        'Selecciona un equipo antes de actualizar las resoluciones.',
        'Equipo no seleccionado'
      );
      return;
    }

    if (!Number.isFinite(resolution)) {
      this.alert.warning(
        'La resolución ingresada no es un número válido.',
        'Resolución inválida'
      );
      return;
    }

    this.alert
      .confirm(
        `Se detectaron inconsistencias en las resoluciones del equipo "${equipmentId}". ¿Deseas actualizar el resto de resoluciones guardadas en los certificados a ${resolution}?`,
        'Actualizar resoluciones',
        {
          type: 'question',
          confirmText: 'Actualizar certificados',
          cancelText: 'Mantener actuales',
          dismissible: false,
        }
      )
      .then((confirmar) => {
        if (!confirmar) {
          this.resolution = resolution;
          this.cdr.detectChanges();
          return;
        }

        this.cert.actualizarResolucion(equipmentId, resolution).subscribe({
          next: (res) => {
            if (!res?.ok) {
              this.alert.warning(
                res?.message ?? 'No se pudo actualizar la resolución del equipo.',
                'Actualización incompleta'
              );
              this.cdr.detectChanges();
              return;
            }

            this.resolution = resolution;
            this.alert.success(
              `Resolución actualizada a ${resolution} para el equipo "${equipmentId}".`,
              'Resolución actualizada'
            );
            this.cargarResolution(equipmentId);
            this.cdr.detectChanges();
          },
          error: (error) => {
            console.error('Error al actualizar la resolución:', error);
            const mensaje =
              error?.status === 404
                ? `No se encontró el equipo "${equipmentId}".`
                : (error?.error?.message ?? 'Error interno al actualizar la resolución.');

            this.alert.error(mensaje, 'Error al actualizar');
            this.cdr.detectChanges();
          },
        });
      })
      .catch((err) => {
        console.error('Error resolviendo confirmación de resoluciones:', err);
        this.cdr.detectChanges();
      });
  }

  private construirLabelIncertidumbre(
    clave: string,
    modo: 'absoluta' | 'porcentual',
    incluirDistribucion = false
  ): string {
    const item =
      this.catalogoIncertidumbres[clave] ?? this.catalogoFallback[clave];

    const partes: string[] = [modo];
    if (incluirDistribucion && item?.distribution) {
      partes.push(item.distribution.toLowerCase());
    }

    if (!item?.name) {
      return `${clave} (${partes.join(' · ')})`;
    }

    return `${item.clave} · ${item.name} (${partes.join(' · ')})`;
  }

  private obtenerIncertidumbrePorClave(
    clave: string
  ): Promise<{ id: number; obsolete: boolean; clave: string; name?: string }> {
    return new Promise((resolve, reject) => {
      this.incertidumbreService.obtenerPorClave(clave).subscribe({
        next: (res) => {
          if (res?.ok && res.data) {
            const d: any = res.data;
            resolve({
              id: Number(d.id),
              obsolete: Boolean(d.obsolete),
              clave: String(d.clave ?? clave),
              name: d.name ? String(d.name) : undefined,
            });
          } else {
            reject(new Error(`Incertidumbre "${clave}" no encontrada.`));
          }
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

    const usuariosPorColumna = r.etiquetasColumnas.map(
      (_, idx) => r.usuariosColumnas?.[idx]?.trim() || '—'
    );

    // 1) Datos crudos
    row(['=== DATOS CARGADOS EN LAS HOJAS ===']);
    row(['Unidad', r.unit || '—']);
    lineas.push('');

    const headerDut: any[] = ['Fila'];
    const headerRef: any[] = [''];
    const headerUser: any[] = ['Usuario'];
    const headerCols: any[] = ['Columnas'];

    r.datosPorOperador.forEach((d) => {
      headerDut.push(d.etiqueta, '', '');
      headerRef.push('dut', 'dut (formateado)', 'ref');
      headerUser.push(d.usuario || '—', '', '');
      headerCols.push(
        `medida=${d.columnaMedidaKey} | ref=${d.columnaReferenciaKey}`,
        '',
        ''
      );
    });

    row(headerDut);
    row(headerRef);
    row(headerUser);
    row(headerCols);

    for (let f = 0; f < r.nMax; f++) {
      const fila: any[] = [f + 1];
      for (const d of r.datosPorOperador) {
        if (f < d.dut.length) {
          fila.push(
            this.fmt(d.dut[f]),
            d.valoresFormateados[f] ?? '',
            this.fmt(d.ref[f])
          );
        } else {
          fila.push('', '', '');
        }
      }
      row(fila);
    }

    lineas.push('');
    lineas.push('');

    // 2) Errores absolutos
    row(['=== ERRORES ABSOLUTOS POR OPERADOR ===']);
    row(['Unidad', r.unit || '—']);
    lineas.push('');
    row(['Fila', ...r.etiquetasColumnas]);
    row(['Usuario', ...usuariosPorColumna]);
    for (let f = 0; f < r.nMax; f++) {
      const fila: any[] = [f + 1];
      for (const col of r.erroresAbsolutosPorOperador) {
        fila.push(f < col.length ? this.fmt(col[f]) : '');
      }
      row(fila);
    }

    lineas.push('');
    lineas.push('');

    // 3) Errores porcentuales
    row(['=== ERRORES PORCENTUALES POR OPERADOR (%) ===']);
    row(['Unidad', '%']);
    lineas.push('');
    row(['Fila', ...r.etiquetasColumnas]);
    row(['Usuario', ...usuariosPorColumna]);
    for (let f = 0; f < r.nMax; f++) {
      const fila: any[] = [f + 1];
      for (const col of r.erroresPorcentualesPorOperador) {
        fila.push(f < col.length ? this.fmt(col[f]) : '');
      }
      row(fila);
    }

    lineas.push('');
    row(['=== RESUMEN ===']);
    row(['Equipo', this.selectedEquipmentId]);
    row(['PT', this.selectedPt]);
    row(['Referencia', r.ref_value]);
    row(['Unidad', r.unit]);
    row(['Tablas', r.nTablas]);
    row(['n por columna', r.nPorColumna.join(' | ')]);
    row(['n mínimo', r.nMin]);
    row(['n máximo', r.nMax]);
    row(['Longitudes distintas', r.longitudesDistintas ? 'Sí' : 'No']);
    row([
      'Usuarios hojas',
      usuariosPorColumna.filter((u) => u && u !== '—').join(' | ') || '—',
    ]);
    row(['Meses calibración patrón', this.mesesCalibracionPatron ?? '—']);
    row(['Última calibración patrón', this.calibracionPatron ?? '—']);
    row(['Próxima calibración patrón', this.proximaCalibracionPatron ?? '—']);
    lineas.push('');

    row(['Repetibilidad absoluta']);
    row(['u', this.fmt(r.repAbs.uncertainty)]);
    row(['dof', this.fmt(r.repAbs.dof)]);
    row(['unit', r.unit]);
    lineas.push('');

    row(['Repetibilidad porcentual']);
    row(['u', this.fmt(r.repPct.uncertainty)]);
    row(['dof', this.fmt(r.repPct.dof)]);
    row(['unit', '%']);
    lineas.push('');

    row(['Reproducibilidad absoluta']);
    row(['u', this.fmt(r.reprodAbs.uncertainty)]);
    row(['dof', this.fmt(r.reprodAbs.dof)]);
    row(['unit', r.unit]);
    lineas.push('');

    row(['Reproducibilidad porcentual']);
    row(['u', this.fmt(r.reprodPct.uncertainty)]);
    row(['dof', this.fmt(r.reprodPct.dof)]);
    row(['unit', '%']);
    lineas.push('');

    row(['Resolución (Tipo B rectangular)']);
    row(['cifra significativa (máx.)', r.resolucionDetalle.cifraSignificativaMax]);
    row(['dígitos de resolución', r.resolucionDetalle.digitosResolucion]);
    row(['u = res/(2√3)', this.fmt(r.resolucionDetalle.uncertainty)]);
    row(['dof', '0']);
    row(['dof_inf', '1 (infinito)']);
    row(['hay cifras distintas', r.resolucionDetalle.hayCifrasDistintas ? 'Sí' : 'No']);
    row(['unit', r.unit]);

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
    return Math.abs(n) < 1e-3
      ? n.toExponential(6)
      : n.toFixed(6).replace(/\.?0+$/, '');
  }

  fmt4(n: number | null | undefined): string {
    if (n == null || !Number.isFinite(n)) return '—';
    if (Math.abs(n) >= 1e-3) {
      return n.toFixed(4).replace(/\.?0+$/, '');
    }
    return n.toExponential(4);
  }

  fmtSig2(n: number | null | undefined): string {
      return fmtSig2(n);
  }

  filasParaTabla(r: ResultadoCalculo): number[] {
    return Array.from({ length: r.nMax }, (_, i) => i);
  }
}

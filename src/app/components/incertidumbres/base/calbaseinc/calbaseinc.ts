// archivo: src/app/.../calbaseinc.ts (el path que ya tengas)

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
import {
  CalUncertainty,
  IncaldbService,
} from '../../../../services/database/result/incaldb.service';
import { IncertidumbreService } from '../../../../services/database/home/incertidumbre.service';
import { DataSheet } from '../../../../models/hojadatos.models';
import { UncertaintyOutput } from '../../../../models/inc.cal.models';
import { fmtSig2 } from '../../../../models/r.stats.util';

// ── Claves de incertidumbre ──
type ClaveIncertidumbre = 'U1' | 'U2' | 'U3' | 'U4';

// ── Tipos locales ──
interface TablaHoja {
  tablaIndex: number;
  clave_u: string[];
  unit: string;
  certificate_id: string;
  table_id: string;
  date_cal: string | null;
  ref_value: string;
  ref_min: number | null;
  ref_max: number | null;
  calibration_interval: number | null;
  comments: string;
  columns: Array<{ key: string; label: string; unit?: string }>;
  rows: Array<Record<string, string | number | null>>;
}

interface HojaOpcion {
  hojaId: number;
  createdAt: string | null;
  fechaHoja: string;
  creadoPor: string;
  pt: string;
  equipment_id: string;
  indice: number;
  tablas: TablaHoja[];
  clavesPresentes: ClaveIncertidumbre[];
}

interface CalculoDisponible {
  clave: ClaveIncertidumbre;
  nombre: string;
  descripcion: string;
  disponible: boolean;
  motivo?: string;
  uncertainty?: number;
  dof?: number;
  dofInf?: boolean;
  /** Estado de la incertidumbre en el catálogo */
  estadoCatalogo?: 'ok' | 'obsoleta' | 'no-existe';
}

interface ResultadoBase {
  referencia: UncertaintyOutput | null;
  estabilidad: UncertaintyOutput | null;
  sesgo: UncertaintyOutput | null;
  deriva: UncertaintyOutput | null;
}

interface CertificadoResumen {
  certificate_id: string;
  table_id: string;
  date_cal: string | null;
  fechaMs: number;
  diasDesdeAnterior: number | null;
  mesesDesdeAnterior: number | null;
  nErrores: number;
  mediaError: number;
}

interface EquipoOpcion {
  id: string;
  nombre: string;
  label: string;
}

const CLAVES_ORDEN: readonly ClaveIncertidumbre[] = ['U1', 'U2', 'U3', 'U4'];

/** Clave obsoleta que NO se calcula ni se guarda */
const CLAVE_OBSOLETA: ClaveIncertidumbre = 'U2';

@Component({
  selector: 'app-calbaseinc',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './calbaseinc.html',
  styleUrl: './calbaseinc.css',
})
export class Calbaseinc implements OnInit {
  private readonly alert = inject(AlertService);
  private readonly hojasService = inject(HojadatosService);
  private readonly equipmentService = inject(EquipmentService);
  private readonly incCal = inject(IncCalService);
  private readonly incaldb = inject(IncaldbService);
  private readonly incertidumbreService = inject(IncertidumbreService);
  private readonly cdr = inject(ChangeDetectorRef);

  // ── Filtros ──
  equipmentIds: EquipoOpcion[] = [];
  selectedEquipmentId = '';
  ptsDisponibles: string[] = [];
  selectedPt = '';
  calibration: any = 0;

  // ── Hojas ──
  hojasDisponibles: HojaOpcion[] = [];
  selectedHojaId: number | null = null;
  hojaSeleccionada: HojaOpcion | null = null;

  // ── Estado ──
  cargandoEquipos = false;
  cargandoPts = false;
  cargandoHojas = false;
  calculando = false;
  guardando = false;
  mostrarResultado = false;
  guardadoExitoso = false;

  resultado: ResultadoBase | null = null;
  calculos: CalculoDisponible[] = [];

  private readonly CLAVES = {
    importada: 'U1',
    estabilidad: 'U2',
    sesgo: 'U3',
    deriva: 'U4',
  } as const satisfies Record<string, ClaveIncertidumbre>;

  /** Umbral para considerar el dof como infinito (evita overflow en decimal(20,6)). */
  private readonly DOF_INF_UMBRAL = 1e6;
  unit_val = '';

  ngOnInit(): void {
    this.cargarEquipos();
  }

  // ── Carga de equipos ──
  private cargarEquipos(): void {
    this.cargandoEquipos = true;
    this.cdr.detectChanges();

    this.equipmentService.getPatronesCruzados().subscribe({
      next: (patrones) => {
        const mapaEquipos = new Map<string, EquipoOpcion>();

        for (const p of patrones ?? []) {
          const rawId = String(p?.id ?? '').trim();
          if (!rawId) continue;

          const nombreCrudo = String(
            (p as any)?.nombre ??
              (p as any)?.name ??
              (p as any)?.descripcion ??
              (p as any)?.equipo ??
              ''
          ).trim();

          const partesId = rawId.split('+').map((s) => s.trim()).filter(Boolean);
          const partesNombre = nombreCrudo
            ? nombreCrudo.split('+').map((s) => s.trim())
            : [];

          partesId.forEach((id, idx) => {
            const nombre = partesNombre[idx] || nombreCrudo || '';
            const label = nombre ? `${id} — ${nombre}` : id;
            const actual = mapaEquipos.get(id);

            if (!actual || (!actual.nombre && nombre)) {
              mapaEquipos.set(id, { id, nombre, label });
            }
          });
        }

        this.equipmentIds = Array.from(mapaEquipos.values()).sort((a, b) =>
          a.id.localeCompare(b.id, 'es')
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
    this.cargarHojas();
  }

  // ── Carga de hojas ──
  private cargarHojas(): void {
    this.cargandoHojas = true;
    this.cdr.detectChanges();

    this.hojasService
      .porEquipoPt(this.selectedEquipmentId, this.selectedPt)
      .subscribe({
        next: (hojas: DataSheet[]) => {
          const opciones: HojaOpcion[] = [];

          for (const h of hojas ?? []) {
            const rawFecha =
              (h as any)?.created_at ??
              (h as any)?.createdAt ??
              (h as any)?.fecha ??
              null;

            const rawUsuario = String(
              (h as any)?.created_by ??
                (h as any)?.createdBy ??
                (h as any)?.usuario ??
                (h as any)?.user ??
                ''
            ).trim();

            const data = this.hojasService.parseData<any>(h);
            const rawTables = data?.['Data Table'];

            const tablas: TablaHoja[] = Array.isArray(rawTables)
              ? rawTables.map((t: any, idx: number) => {
                  const refStr = String(t?.ref_value ?? '').trim();
                  const nums = refStr.match(/-?\d+(?:[.,]\d+)?/g) ?? [];
                  const ref_min = nums[0]
                    ? Number(nums[0].replace(',', '.'))
                    : null;
                  const ref_max = nums[1]
                    ? Number(nums[1].replace(',', '.'))
                    : null;

                  const claves = Array.isArray(t?.clave_u)
                    ? t.clave_u.map((c: any) =>
                        String(c).trim().toUpperCase()
                      )
                    : [String(t?.clave_u ?? '').trim().toUpperCase()];
                  const ciRaw = Number(t?.calibration_interval);
                  const calibration_interval =
                    Number.isFinite(ciRaw) && ciRaw > 0 ? ciRaw : null;
                  this.calibration = calibration_interval;

                  return {
                    tablaIndex: idx,
                    clave_u: claves,
                    unit: String(t?.unit ?? '').trim(),
                    certificate_id: String(t?.certificate_id ?? ''),
                    table_id: String(t?.table_id ?? ''),
                    date_cal: t?.date_cal ? String(t.date_cal) : null,
                    ref_value: refStr,
                    ref_min,
                    ref_max,
                    calibration_interval,
                    comments: String(t?.comments ?? ''),
                    columns: (t?.columns ?? []).map((c: any) => ({
                      key: String(c.key ?? ''),
                      label: String(c.label ?? c.key ?? ''),
                      unit: c.unit ? String(c.unit) : '',
                    })),
                    rows: Array.isArray(t?.rows) ? t.rows : [],
                  };
                })
              : [];

            // Claves presentes en la hoja (unión de todas las tablas)
            const clavesSet = new Set<string>();
            for (const t of tablas) {
              for (const c of t.clave_u) {
                if (CLAVES_ORDEN.includes(c as ClaveIncertidumbre)) {
                  clavesSet.add(c);
                }
              }
            }
            const clavesPresentes = CLAVES_ORDEN.filter((c) =>
              clavesSet.has(c)
            );

            // ── Validación: solo hojas con U1, U2, U3 y U4 ──
            const tieneTodasLasClaves =
              clavesPresentes.length === CLAVES_ORDEN.length &&
              CLAVES_ORDEN.every((c) => clavesSet.has(c));

            if (!tieneTodasLasClaves) {
              console.info(
                `[calbaseinc] Hoja #${h.id} descartada: no contiene todas las claves ${CLAVES_ORDEN.join(
                  ', '
                )}. Presentes: [${clavesPresentes.join(', ') || 'ninguna'}].`
              );
              continue;
            }

            opciones.push({
              hojaId: Number(h.id ?? 0),
              createdAt: rawFecha ? String(rawFecha) : null,
              fechaHoja: this.formatearFechaHoja(rawFecha),
              creadoPor: rawUsuario || '—',
              pt: String(h.pt ?? ''),
              equipment_id: this.selectedEquipmentId,
              indice: opciones.length,
              tablas,
              clavesPresentes,
            });
          }

          // Más reciente primero
          opciones.sort((a, b) => {
            const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
            const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
            return tb - ta;
          });

          this.hojasDisponibles = opciones;
          this.cargandoHojas = false;

          if (opciones.length > 0) {
            this.seleccionarHoja(opciones[0].hojaId);
          } else {
            this.selectedHojaId = null;
            this.hojaSeleccionada = null;
            this.alert.warning(
              `No hay hojas de datos que contengan las 4 claves (${CLAVES_ORDEN.join(
                ', '
              )}) para el equipo "${this.selectedEquipmentId}" y PT "${this.selectedPt}".`,
              'Sin hojas válidas'
            );
          }

          this.cdr.detectChanges();
        },
        error: () => {
          this.cargandoHojas = false;
          this.cdr.detectChanges();
          this.alert.error('No se pudieron cargar las hojas del PT.', 'Error');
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

  onHojaChange(): void {
    if (this.selectedHojaId == null) {
      this.hojaSeleccionada = null;
    } else {
      this.hojaSeleccionada =
        this.hojasDisponibles.find((h) => h.hojaId === this.selectedHojaId) ??
        null;
    }
    this.resultado = null;
    this.calculos = [];
    this.mostrarResultado = false;
    this.guardadoExitoso = false;
    this.cdr.detectChanges();
  }

  private seleccionarHoja(hojaId: number): void {
    this.selectedHojaId = hojaId;
    this.onHojaChange();
  }

  private resetSelectors(keepPt = false): void {
    if (!keepPt) {
      this.selectedPt = '';
      this.ptsDisponibles = [];
    }
    this.hojasDisponibles = [];
    this.selectedHojaId = null;
    this.hojaSeleccionada = null;
    this.resultado = null;
    this.calculos = [];
    this.mostrarResultado = false;
    this.guardadoExitoso = false;
    this.cdr.detectChanges();
  }

  // ── Helpers numéricos ──
  private parseNumero(v: any): number {
    if (typeof v === 'number') return v;
    const s = String(v).trim().replace(',', '.');
    const m = s.match(/-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/);
    return m ? Number(m[0]) : NaN;
  }

  private extraerColumna(t: TablaHoja, colKey: string): number[] {
    const out: number[] = [];
    for (const row of t.rows ?? []) {
      const v = row?.[colKey];
      if (v === null || v === undefined || String(v).trim() === '') continue;
      const n = this.parseNumero(v);
      if (Number.isFinite(n)) out.push(n);
    }
    return out;
  }

  private erroresDe(t: TablaHoja): number[] {
    return this.extraerColumna(t, 'error');
  }

  private incertidumbresDe(t: TablaHoja): number[] {
    return this.extraerColumna(t, 'incertidumbre');
  }

  private normalizarDof(output: UncertaintyOutput | null): {
    dof: number;
    dofInf: boolean;
  } {
    const d = output?.dof;
    if (d == null || !Number.isFinite(d) || d >= this.DOF_INF_UMBRAL) {
      return { dof: 0, dofInf: true };
    }
    return { dof: d, dofInf: false };
  }

  // ── Cálculo U1, U3, U4 (U2 excluida por obsoleta) ──
  private tieneClaveU(tabla: any, clave: string): boolean {
    const raw = tabla?.clave_u;
    if (Array.isArray(raw)) {
      return raw.map((v) => String(v ?? '').trim()).includes(clave);
    }
    return String(raw ?? '').trim().includes(clave);
  }

  async calcular(): Promise<void> {
    if (!this.hojaSeleccionada) {
      this.alert.warning('Selecciona una hoja de datos.', 'Sin hoja');
      return;
    }

    this.calculando = true;
    this.cdr.detectChanges();

    try {
      const etiquetasCatalogo = await this.obtenerEtiquetasCatalogo();
      const etiquetasBd: Record<ClaveIncertidumbre, string> = {
        U1: etiquetasCatalogo.U1.etiqueta,
        U2: etiquetasCatalogo.U2.etiqueta,
        U3: etiquetasCatalogo.U3.etiqueta,
        U4: etiquetasCatalogo.U4.etiqueta,
      };

      const res: ResultadoBase = {
        referencia: null,
        estabilidad: null,
        sesgo: null,
        deriva: null,
      };
      const calculos: CalculoDisponible[] = [];
      const tablas = Array.isArray(this.hojaSeleccionada.tablas)
        ? this.hojaSeleccionada.tablas
        : [];

      // ── U1: Incertidumbre importada ──
      {
        const nombreU1 = etiquetasBd['U1'];
        try {
          const t = tablas.find((x) => this.tieneClaveU(x, 'U1'));
          if (!t) throw new Error('No hay tabla con clave U1');

          const unidadInc = this.obtenerUnidadColumna(t, 'incertidumbre');
          const unidadErr = this.obtenerUnidadColumna(t, 'error');
          const unidadResuelta = this.validarMismaUnidad(
            unidadErr ? [unidadInc, unidadErr] : [unidadInc],
            `${nombreU1} (U1)`
          );

          const incs = this.incertidumbresDe(t).filter(
            (v): v is number => typeof v === 'number' && Number.isFinite(v)
          );
          if (incs.length === 0) {
            throw new Error(
              'Sin valores válidos en columna "incertidumbre" en U1'
            );
          }

          res.referencia = this.incCal.calcularReferencia({
            incertidumbres: incs,
          });
          const norm = this.normalizarDof(res.referencia);
          calculos.push({
            clave: 'U1',
            nombre: nombreU1,
            descripcion: `u_ref = incertidumbre / 2 (${unidadResuelta})`,
            unit: unidadResuelta,
            disponible: true,
            uncertainty: res.referencia.uncertainty,
            dof: norm.dof,
            dofInf: norm.dofInf,
            estadoCatalogo: etiquetasCatalogo.U1.estado,
          } as CalculoDisponible);
        } catch (e: any) {
          calculos.push({
            clave: 'U1',
            nombre: nombreU1,
            descripcion: 'u_ref = incertidumbre / 2',
            disponible: false,
            motivo: e?.message ?? 'error',
            estadoCatalogo: etiquetasCatalogo.U1.estado,
          });
        }
      }

      // ── U2: OMITIDA (obsoleta en catálogo) ──
      // No se calcula, no se agrega a `calculos`. Solo se registra en consola
      // con fines de diagnóstico.
      {
        const tieneU2 = tablas.some((x) => this.tieneClaveU(x, 'U2'));
        console.info(
          '[calbaseinc] U2 (Estabilidad) omitida por estar OBSOLETA en catálogo.',
          { tieneTablasU2EnHoja: tieneU2 }
        );
      }

      // ── U3: Sesgo ──
      {
        const nombreU3 = etiquetasBd['U3'];
        try {
          const t = tablas.find((x) => this.tieneClaveU(x, 'U3'));
          if (!t) throw new Error('No hay tabla con clave U3');

          const unidadErr = this.obtenerUnidadColumna(t, 'error');
          const unidadInc = this.obtenerUnidadColumna(t, 'incertidumbre');
          const unidadResuelta = this.validarMismaUnidad(
            unidadInc ? [unidadErr, unidadInc] : [unidadErr],
            `${nombreU3} (U3)`
          );

          const errores = this.erroresDe(t).filter(
            (v): v is number => typeof v === 'number' && Number.isFinite(v)
          );
          if (errores.length === 0) throw new Error('Sin errores válidos en U3');

          res.sesgo = this.incCal.calcularSesgo({
            medidas: errores,
            referencia: errores.map(() => 0),
            porcentaje: false,
          });
          const norm = this.normalizarDof(res.sesgo);
          calculos.push({
            clave: 'U3',
            nombre: nombreU3,
            descripcion: `|media(error)| respecto a 0 (${unidadResuelta})`,
            unit: unidadResuelta,
            disponible: true,
            uncertainty: res.sesgo.uncertainty,
            dof: norm.dof,
            dofInf: norm.dofInf,
            estadoCatalogo: etiquetasCatalogo.U3.estado,
          } as CalculoDisponible);
        } catch (e: any) {
          calculos.push({
            clave: 'U3',
            nombre: nombreU3,
            descripcion: '|media(error)| respecto a 0',
            disponible: false,
            motivo: e?.message ?? 'error',
            estadoCatalogo: etiquetasCatalogo.U3.estado,
          });
        }
      }

      // ── U4: Deriva (entre certificaciones) ──
      {
        const nombreU4 = etiquetasBd['U4'];
        try {
          const candidatosU4 = tablas.filter((x) => this.tieneClaveU(x, 'U4'));
          if (candidatosU4.length < 2) {
            throw new Error('Se requieren ≥2 certificaciones (U4) para deriva');
          }

          const unidadesU4: Array<string | null> = [];
          const tabs = candidatosU4
            .map((x) => {
              const unidadErr = this.obtenerUnidadColumna(x, 'error');
              const unidadInc = this.obtenerUnidadColumna(x, 'incertidumbre');
              unidadesU4.push(unidadErr);
              if (unidadInc) {
                unidadesU4.push(unidadInc);
              }

              const errs = this.erroresDe(x).filter(
                (v): v is number => typeof v === 'number' && Number.isFinite(v)
              );
              const media =
                errs.length > 0
                  ? errs.reduce((a, b) => a + b, 0) / errs.length
                  : NaN;
              const fecha = x.date_cal ? new Date(x.date_cal).getTime() : NaN;

              return {
                fecha,
                media,
                intervalo: x.calibration_interval,
              };
            })
            .filter(
              (x) =>
                Number.isFinite(x.media) &&
                Number.isFinite(x.fecha) &&
                x.fecha > 0
            )
            .sort((a, b) => a.fecha - b.fecha);

          const unidadResuelta = this.validarMismaUnidad(
            unidadesU4,
            `${nombreU4} (U4)`
          );

          if (tabs.length < 2) {
            throw new Error(
              'Se requieren ≥2 certificaciones válidas con fecha y error (U4) para deriva'
            );
          }

          const intervalos = Array.from(
            new Set(
              tabs
                .map((t) => t.intervalo)
                .filter(
                  (v): v is number =>
                    v != null && Number.isFinite(v) && v > 0
                )
            )
          ).sort((a, b) => a - b);

          let intervaloCalibracion: number;

          if (intervalos.length === 0) {
            intervaloCalibracion = 0;
          } else if (intervalos.length === 1) {
            intervaloCalibracion = intervalos[0];
          } else {
            const opciones = intervalos
              .map((v) => `${v} mes${v === 1 ? '' : 'es'}`)
              .join(', ');

            const elegido = await this.alert.prompt(
              `Las tablas U4 tienen intervalos de calibración distintos (${opciones}). ` +
                `Indica cuál usar para el cálculo de la deriva (en meses):`,
              'Intervalo de calibración',
              {
                prompt: {
                  inputType: 'number',
                  defaultValue: String(intervalos[0]),
                  placeholder: 'Ej. 12',
                },
              }
            );

            if (elegido == null || String(elegido).trim() === '') {
              this.alert.info(
                'Cálculo cancelado: no se especificó intervalo de calibración.',
                'Cancelado'
              );
              return;
            }

            const n = Number(String(elegido).replace(',', '.'));
            if (!Number.isFinite(n) || n <= 0) {
              throw new Error(
                `Intervalo de calibración inválido: "${elegido}". Debe ser un número > 0.`
              );
            }
            intervaloCalibracion = n;
          }

          const erroresMedias = tabs.map((t) => t.media);
          const meses = tabs.slice(1).map((t, i) => {
            const dias = (t.fecha - tabs[i].fecha) / (1000 * 60 * 60 * 24);
            return Math.max(dias / 30.44, 1);
          });

          res.deriva = this.incCal.calcularDeriva({
            errores: erroresMedias,
            tiempoIntermedio: meses,
            intervaloCalibracion,
          });
          const norm = this.normalizarDof(res.deriva);
          calculos.push({
            clave: 'U4',
            nombre: nombreU4,
            descripcion: `Cambio de error entre certificaciones (intervalo ${intervaloCalibracion} m, ${unidadResuelta})`,
            unit: unidadResuelta,
            disponible: true,
            uncertainty: res.deriva.uncertainty,
            dof: norm.dof,
            dofInf: norm.dofInf,
            estadoCatalogo: etiquetasCatalogo.U4.estado,
          } as CalculoDisponible);
        } catch (e: any) {
          calculos.push({
            clave: 'U4',
            nombre: nombreU4,
            descripcion: 'Cambio de error entre certificaciones',
            disponible: false,
            motivo: e?.message ?? 'error',
            estadoCatalogo: etiquetasCatalogo.U4.estado,
          });
        }
      }

      this.resultado = res;
      this.calculos = calculos;
      this.mostrarResultado = true;
      this.guardadoExitoso = false;

      const disponibles = calculos.filter((c) => c.disponible).length;
      this.alert.success(
        `Cálculo completado: ${disponibles} de ${calculos.length} componentes (U2 omitida por obsoleta).`,
        'Listo'
      );
    } catch (e: any) {
      this.alert.error(
        `Mala configuración del cálculo: ${e?.message || 'error en el cálculo.'}`,
        'Mala configuración del cálculo'
      );
    } finally {
      this.calculando = false;
      this.cdr.detectChanges();
    }
  }

  // ── Guardar ──
  async guardar(): Promise<void> {
    if (!this.resultado || !this.hojaSeleccionada) {
      this.alert.warning('No hay resultado para guardar.', 'Sin datos');
      return;
    }
    if (this.guardando || this.guardadoExitoso) return;

    const calculosGuardables = this.calculos.filter(
      (c) => c.disponible && c.uncertainty != null
    );
    if (calculosGuardables.length === 0) {
      this.alert.warning(
        'No hay componentes calculados para guardar.',
        'Sin datos'
      );
      return;
    }

    this.guardando = true;
    this.cdr.detectChanges();

    try {
      const hojaId = this.hojaSeleccionada.hojaId;
      const creados: CalUncertainty[] = [];

      const omitidosObsoletas: Array<{ clave: string; nombre: string }> = [];
      const omitidosNoExisten: Array<{ clave: string; nombre: string }> = [];
      const yaGuardados: Array<{ clave: string; nombre: string }> = [];

      const [calculosExistentes, vinculos] = await Promise.all([
        this.incaldb.listarCalUncertainty(),
        this.incaldb.listar({ data_sheet_id: hojaId }),
      ]);

      for (const calc of calculosGuardables) {
        // Defensa: nunca guardar U2 aunque llegue por error
        if (calc.clave === CLAVE_OBSOLETA) {
          omitidosObsoletas.push({
            clave: calc.clave,
            nombre: calc.nombre,
          });
          calc.estadoCatalogo = 'obsoleta';
          continue;
        }

        let catalog: { id: number; etiqueta?: string; obsolete: boolean };
        try {
          catalog = await this.obtenerIncertidumbrePorClave(calc.clave);
        } catch (e: any) {
          const esObsoleta = Boolean(e?.obsolete);
          if (esObsoleta) {
            omitidosObsoletas.push({
              clave: calc.clave,
              nombre: calc.nombre,
            });
            calc.estadoCatalogo = 'obsoleta';
          } else {
            omitidosNoExisten.push({
              clave: calc.clave,
              nombre: calc.nombre,
            });
            calc.estadoCatalogo = 'no-existe';
          }
          continue;
        }

        if (catalog.obsolete) {
          omitidosObsoletas.push({
            clave: calc.clave,
            nombre: calc.nombre,
          });
          calc.estadoCatalogo = 'obsoleta';
          continue;
        }
        calc.estadoCatalogo = 'ok';

        const nombreCatalogo = catalog.etiqueta ?? calc.nombre;

        const yaExiste = (calculosExistentes ?? []).some((c) =>
          (vinculos ?? []).some(
            (v) =>
              Number(v.calc_id) === Number(c.id) &&
              Number(v.u_id) === Number(catalog.id) &&
              Number(v.data_sheet_id) === hojaId
          )
        );

        if (yaExiste) {
          yaGuardados.push({ clave: calc.clave, nombre: nombreCatalogo });
          continue;
        }

        const dofInf = calc.dofInf === true;
        const dof = dofInf ? 0 : (calc.dof ?? 0);

        const cu = await this.incaldb.crearCalUncertaintyConHojas({
          u_id: catalog.id,
          equipment_id: this.selectedEquipmentId,
          pt: this.selectedPt,
          uncertainty: calc.uncertainty!,
          unit: this.unit_val,
          dof,
          dof_inf: dofInf,
          obsolete: false,
          data_sheet_ids: [hojaId],
        });
        creados.push(cu);
      }

      if (creados.length === 0) {
        const partes: string[] = [];
        if (yaGuardados.length > 0) {
          partes.push(
            `ya guardados: ${yaGuardados
              .map((o) => `${o.clave} (${o.nombre})`)
              .join(', ')}`
          );
        }
        if (omitidosObsoletas.length > 0) {
          partes.push(
            `OBSOLETAS: ${omitidosObsoletas
              .map((o) => `${o.clave} (${o.nombre})`)
              .join(', ')}`
          );
        }
        if (omitidosNoExisten.length > 0) {
          partes.push(
            `NO EXISTEN: ${omitidosNoExisten
              .map((o) => `${o.clave} (${o.nombre})`)
              .join(', ')}`
          );
        }
        this.alert.info(
          `No se crearon nuevos registros. ${partes.join(' | ')}.`,
          'Sin cambios'
        );
        return;
      }

      this.guardadoExitoso = true;
      this.alert.success(
        `Guardados ${creados.length} componente(s) de incertidumbre.`,
        'Guardado'
      );

      if (omitidosObsoletas.length > 0) {
        const detalle = omitidosObsoletas
          .map((o) => `${o.clave} (${o.nombre}) → OBSOLETA en catálogo`)
          .join('; ');
        this.alert.warning(
          `Se omitieron ${omitidosObsoletas.length} componente(s) porque su incertidumbre está OBSOLETA: ${detalle}. ` +
            `Los ${creados.length} restantes sí se guardaron.`,
          'Incertidumbre obsoleta'
        );
      }

      if (omitidosNoExisten.length > 0) {
        const detalle = omitidosNoExisten
          .map((o) => `${o.clave} (${o.nombre}) → NO EXISTE en catálogo`)
          .join('; ');
        this.alert.warning(
          `Se omitieron ${omitidosNoExisten.length} componente(s) porque su clave NO EXISTE en el catálogo: ${detalle}.`,
          'Incertidumbre inexistente'
        );
      }

      console.log('[calbaseinc] Guardado OK', {
        hoja: hojaId,
        creados,
        omitidos_obsoletas: omitidosObsoletas,
        omitidos_no_existen: omitidosNoExisten,
        ya_guardados: yaGuardados,
      });
    } catch (e: any) {
      if (
        e?.status === 409 ||
        e?.error?.code === 'DUPLICATE_CALC_SET' ||
        e?.error?.code === 'ER_DUP_ENTRY'
      ) {
        this.alert.info(
          'El cálculo ya está guardado para esta hoja.',
          'Cálculo ya guardado'
        );
        return;
      }
      console.error('[calbaseinc] Error al guardar', e);
      const detalle =
        e?.error?.message ||
        e?.error?.error ||
        this.incaldb.ultimoError() ||
        e?.message ||
        'No se pudo guardar el resultado.';
      this.alert.error(detalle, 'Error al guardar');
    } finally {
      this.guardando = false;
      this.cdr.detectChanges();
    }
  }

  private obtenerIncertidumbrePorClave(
    clave: ClaveIncertidumbre
  ): Promise<{ id: number; etiqueta?: string; obsolete: boolean }> {
    return new Promise((resolve, reject) => {
      this.incertidumbreService.obtenerPorClave(clave).subscribe({
        next: (res: any) => {
          if (res?.ok && res.data) {
            const data = Array.isArray(res.data) ? res.data[0] : res.data;
            if (data?.id == null) {
              const err: any = new Error(
                `Incertidumbre "${clave}" no encontrada.`
              );
              err.code = res?.code ?? 'NOT_FOUND';
              err.obsolete = Boolean(res?.obsolete);
              reject(err);
              return;
            }
            const etiqueta = (
              data.nombre ??
              data.name ??
              data.etiqueta ??
              data.label ??
              data.descripcion ??
              ''
            )
              .toString()
              .trim();

            resolve({
              id: Number(data.id),
              etiqueta: etiqueta || undefined,
              obsolete:
                data.obsolete === true ||
                data.obsolete === 1 ||
                data.obsolete === '1' ||
                data.obsolete === 'true',
            });
          } else {
            const err: any = new Error(
              `Incertidumbre "${clave}" no encontrada.`
            );
            err.code = res?.code ?? 'NOT_FOUND';
            err.obsolete = Boolean(res?.obsolete);
            reject(err);
          }
        },
        error: (err: any) => {
          const wrapped: any = new Error(
            `Error consultando incertidumbre "${clave}": ${
              err?.error?.message ?? err?.message ?? 'error'
            }`
          );
          wrapped.code = err?.error?.code ?? err?.code ?? 'NOT_FOUND';
          wrapped.obsolete = Boolean(err?.error?.obsolete);
          wrapped.status = err?.status ?? 0;
          reject(wrapped);
        },
      });
    });
  }

  private async obtenerEtiquetasCatalogo(): Promise<
    Record<
      ClaveIncertidumbre,
      { etiqueta: string; estado: 'ok' | 'obsoleta' | 'no-existe' }
    >
  > {
    const defaults: Record<
      ClaveIncertidumbre,
      { etiqueta: string; estado: 'ok' | 'obsoleta' | 'no-existe' }
    > = {
      U1: { etiqueta: 'Incertidumbre importada', estado: 'ok' },
      U2: { etiqueta: 'Estabilidad', estado: 'obsoleta' }, // ← siempre obsoleta
      U3: { etiqueta: 'Sesgo', estado: 'ok' },
      U4: { etiqueta: 'Deriva', estado: 'ok' },
    };

    // Solo consultamos U1, U3, U4 (U2 está forzada como obsoleta)
    const clavesConsultar: ClaveIncertidumbre[] = ['U1', 'U3', 'U4'];
    const etiquetas = { ...defaults };

    await Promise.all(
      clavesConsultar.map(async (clave) => {
        try {
          const catalog = await this.obtenerIncertidumbrePorClave(clave);
          if (catalog.obsolete) {
            etiquetas[clave] = {
              etiqueta: catalog.etiqueta ?? defaults[clave].etiqueta,
              estado: 'obsoleta',
            };
            console.warn(
              `[calbaseinc] Incertidumbre "${clave}" está OBSOLETA en catálogo.`
            );
          } else {
            etiquetas[clave] = {
              etiqueta: catalog.etiqueta ?? defaults[clave].etiqueta,
              estado: 'ok',
            };
          }
        } catch (e: any) {
          const esObsoleta = Boolean(e?.obsolete);
          etiquetas[clave] = {
            etiqueta: defaults[clave].etiqueta,
            estado: esObsoleta ? 'obsoleta' : 'no-existe',
          };
          console.warn(
            `[calbaseinc] No se pudo obtener etiqueta de BD para ${clave} (${
              esObsoleta ? 'OBSOLETA' : 'NO EXISTE'
            }), usando respaldo.`
          );
        }
      })
    );

    console.log('[calbaseinc] Etiquetas de catálogo resueltas:', etiquetas);
    return etiquetas;
  }

  // ── Helpers de presentación ──
  fmt4(n: number | null | undefined): string {
    if (n == null || !Number.isFinite(n)) return '—';
    if (Math.abs(n) >= 1e-3) {
      return n.toFixed(4).replace(/\.?0+$/, '');
    }
    return n.toExponential(4);
  }

  exportarExcel(): void {
    if (!this.resultado || !this.hojaSeleccionada) {
      this.alert.warning('No hay resultado para exportar.', 'Sin datos');
      return;
    }

    const sep = ',';
    const esc = (s: any) => {
      const str = String(s ?? '');
      return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
    };
    const lineas: string[] = [];
    const row = (arr: any[]) => lineas.push(arr.map(esc).join(sep));

    const h = this.hojaSeleccionada;

    row(['Hoja de datos']);
    row(['Hoja ID', h.hojaId]);
    row(['Equipo', this.selectedEquipmentId]);
    row(['PT', this.selectedPt]);
    row(['Fecha hoja', h.fechaHoja]);
    row(['Creado por', h.creadoPor]);
    lineas.push('');

    const certs = this.certificadosOrdenados;
    row([
      'Certificado',
      'Tabla ID',
      'Fecha cal.',
      'Días vs anterior',
      'Meses vs anterior',
      'n errores',
      'Media error',
    ]);
    certs.forEach((c) => {
      row([
        c.certificate_id,
        c.table_id,
        this.formatearFechaHoja(c.date_cal),
        c.diasDesdeAnterior ?? '',
        c.mesesDesdeAnterior != null ? this.fmt4(c.mesesDesdeAnterior) : '',
        c.nErrores,
        this.fmt4(c.mediaError),
      ]);
    });
    lineas.push('');

    row(['Detalle de errores e incertidumbres por certificado']);
    row(['Certificado', 'Tabla ID', 'Fecha cal.', 'Fila', 'Error', 'Incertidumbre']);
    for (const t of h.tablas) {
      const errores = this.erroresDe(t);
      const incs = this.incertidumbresDe(t);
      const n = Math.max(errores.length, incs.length);
      for (let i = 0; i < n; i++) {
        row([
          t.certificate_id,
          t.table_id,
          this.formatearFechaHoja(t.date_cal),
          i + 1,
          errores[i] ?? '',
          incs[i] ?? '',
        ]);
      }
    }
    lineas.push('');

    row(['Resultados de incertidumbre']);
    row(['Clave', 'Componente', 'Descripción', 'u', 'gl', 'dof_inf', 'Estado']);
    for (const c of this.calculos) {
      row([
        c.clave,
        c.nombre,
        c.descripcion,
        c.disponible ? this.fmt4(c.uncertainty) : '',
        c.disponible ? (c.dofInf ? '∞' : this.fmt4(c.dof)) : '',
        c.dofInf ? 1 : 0,
        c.disponible ? 'OK' : `N/A: ${c.motivo ?? ''}`,
      ]);
    }

    const csv = '\uFEFF' + lineas.join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safe = `${this.selectedEquipmentId}_${this.selectedPt}_${h.hojaId}`.replace(
      /[^\w.-]/g,
      '_'
    );
    a.download = `CalBaseInc_${safe}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    this.alert.success('CSV generado.', 'Exportado');
  }

  get certificadosOrdenados(): CertificadoResumen[] {
    if (!this.hojaSeleccionada) return [];

    const base = this.hojaSeleccionada.tablas
      .map((t) => {
        const errs = this.erroresDe(t);
        const media =
          errs.length > 0 ? errs.reduce((a, b) => a + b, 0) / errs.length : NaN;
        return {
          certificate_id: t.certificate_id,
          table_id: t.table_id,
          date_cal: t.date_cal,
          fechaMs: t.date_cal ? new Date(t.date_cal).getTime() : 0,
          nErrores: errs.length,
          mediaError: media,
        };
      })
      .sort((a, b) => a.fechaMs - b.fechaMs);

    return base.map((c, i) => {
      if (i === 0) {
        return {
          ...c,
          diasDesdeAnterior: null,
          mesesDesdeAnterior: null,
        };
      }
      const prev = base[i - 1];
      const dias = (c.fechaMs - prev.fechaMs) / (1000 * 60 * 60 * 24);
      return {
        ...c,
        diasDesdeAnterior: Math.round(dias),
        mesesDesdeAnterior: dias / 30.44,
      };
    });
  }

  private obtenerUnidadColumna(
    tabla: any,
    key: 'error' | 'incertidumbre'
  ): string | null {
    const cols = Array.isArray(tabla?.columns) ? tabla.columns : [];
    const col = cols.find(
      (c: any) => String(c?.key ?? '').trim().toLowerCase() === key
    );
    const unit = typeof col?.unit === 'string' ? col.unit.trim() : '';
    return unit || null;
  }

  private validarMismaUnidad(
    unidades: Array<string | null>,
    contexto: string
  ): string {
    const limpias = unidades.filter((u): u is string => Boolean(u && u.trim()));
    if (limpias.length === 0) {
      throw new Error(
        `No se encontró unidad definida en columns para ${contexto}.`
      );
    }

    const primera = limpias[0];
    const distintas = limpias.filter((u) => u !== primera);
    if (distintas.length > 0) {
      const todas = Array.from(new Set(limpias)).join(', ');
      throw new Error(
        `Unidades incompatibles en ${contexto}: ${todas}. Deben coincidir.`
      );
    }
    this.unit_val = limpias[0];
    return primera;
  }

  fmtSig2(n: number | null | undefined): string {
        return fmtSig2(n);
  }

  get totalCalculos(): number {
    return this.calculos.length;
  }

  get totalDisponibles(): number {
    return this.calculos.filter((c) => c.disponible).length;
  }

  get puedeCalcular(): boolean {
    return !!this.hojaSeleccionada && !this.calculando && !this.guardando;
  }

  get puedeGuardar(): boolean {
    return (
      this.mostrarResultado &&
      this.totalDisponibles > 0 &&
      !this.guardando &&
      !this.guardadoExitoso
    );
  }
}

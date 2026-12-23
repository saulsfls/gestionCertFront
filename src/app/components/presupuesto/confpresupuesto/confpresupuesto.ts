import {
  ChangeDetectorRef,
  Component,
  OnInit,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { AlertService } from '../../../services/core/alert.service';
import { HojadatosService } from '../../../services/database/home/hojadatos.service';
import { EquipmentService } from '../../../services/database/external/equipment.service';
import { IncCalService } from '../../../services/calc/inc.cal.service';
import {
  CalUncertainty,
  IncaldbService,
} from '../../../services/database/result/incaldb.service';
import {
  PresupuestodbService,
  Budget,
  CrearBudgetBody,
} from '../../../services/database/result/presupuestodb.service';
import {
  CalpresupuestodbService,
} from '../../../services/database/result/calpresupuestodb.service';
import {
  CombinadaOutput,
} from '../../../models/inc.cal.models';
import { DataSheet } from '../../../models/hojadatos.models';

// ── Tipos locales ──
interface EquipoOpcion {
  id: string;
  nombre: string;
  label: string;
}

interface CalculoSeleccionable {
  id: number;
  u_id: number;
  u_clave: string;
  u_name: string;
  u_type: string;
  equipment_id: string;
  pt: string;
  unit: string;
  uncertainty: number;
  dof: number;
  dof_inf: boolean;
  obsolete: boolean;
  created_at?: string;
  seleccionado: boolean;
  /** dof normalizado para el cálculo combinado */
  dofEfectivo: number;
}

interface FuenteIncertidumbre {
  nombre: string;
  valor: number;
  pesoPct: number;
}

const DOF_INF = 1e100;

@Component({
  selector: 'app-confpresupuesto',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './confpresupuesto.html',
  styleUrl: './confpresupuesto.css',
})
export class Confpresupuesto implements OnInit {
  private readonly alert = inject(AlertService);
  private readonly hojasService = inject(HojadatosService);
  private readonly equipmentService = inject(EquipmentService);
  private readonly incCal = inject(IncCalService);
  private readonly incaldb = inject(IncaldbService);
  private readonly budgetdb = inject(PresupuestodbService);
  private readonly calBudgetdb = inject(CalpresupuestodbService);
  private readonly cdr = inject(ChangeDetectorRef);

  // ── Filtros ──
  equipmentIds: EquipoOpcion[] = [];
  selectedEquipmentId = '';
  ptsDisponibles: string[] = [];
  selectedPt = '';
  unidadesDisponibles: string[] = [];
  selectedUnit = '';

  // ── Datos ──
  calculosDisponibles: CalculoSeleccionable[] = [];
  calculosFiltrados: CalculoSeleccionable[] = [];

  // ── Estado ──
  cargandoEquipos = false;
  cargandoPts = false;
  cargandoCalculos = false;
  calculando = false;
  guardando = false;
  mostrarResultado = false;
  guardadoExitoso = false;

  // ── Resultado combinado ──
  resultadoCombinado: CombinadaOutput | null = null;

  // ── Presupuesto guardado ──
  budgetGuardado: Budget | null = null;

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
    this.cargarCalculos();
  }

  // ── Carga de cálculos (cal_uncertainty) ──
  private async cargarCalculos(): Promise<void> {
    this.cargandoCalculos = true;
    this.cdr.detectChanges();

    try {
      const rows: CalUncertainty[] = await this.incaldb.listarCalUncertainty();

      const lista: CalculoSeleccionable[] = (rows ?? [])
        .filter(
          (r) =>
            !r.obsolete &&
            String(r.equipment_id ?? '') === this.selectedEquipmentId &&
            String(r.pt ?? '') === this.selectedPt
        )
        .map((r) => {
          const dofInf = Boolean(r.dof_inf);
          const dof = dofInf ? 0 : Number(r.dof ?? 0);
          return {
            id: Number(r.id),
            u_id: Number(r.u_id),
            u_clave: String(r.u_clave ?? '').trim().toUpperCase(),
            u_name: String(r.u_name ?? r.u_clave ?? ''),
            u_type: String(r.u_type ?? ''),
            equipment_id: String(r.equipment_id ?? ''),
            pt: String(r.pt ?? ''),
            unit: String(r.unit ?? '').trim(),
            uncertainty: Number(r.uncertainty ?? 0),
            dof,
            dof_inf: dofInf,
            obsolete: Boolean(r.obsolete),
            created_at: r.created_at ? String(r.created_at) : undefined,
            seleccionado: false,
            dofEfectivo: dofInf ? DOF_INF : dof,
          };
        });

      this.calculosDisponibles = lista;

      const unidades = new Set<string>();
      for (const c of lista) {
        if (c.unit) unidades.add(c.unit);
      }
      this.unidadesDisponibles = Array.from(unidades).sort((a, b) =>
        a.localeCompare(b, 'es')
      );

      if (this.unidadesDisponibles.length === 1) {
        this.selectedUnit = this.unidadesDisponibles[0];
        this.filtrarPorUnidad();
      } else {
        this.selectedUnit = '';
        this.calculosFiltrados = [];
      }
    } catch (e) {
      console.error('[confpresupuesto] Error cargando cálculos', e);
      this.alert.error('No se pudieron cargar los cálculos.', 'Error');
    } finally {
      this.cargandoCalculos = false;
      this.cdr.detectChanges();
    }
  }

  onUnitChange(): void {
    this.filtrarPorUnidad();
  }

  private filtrarPorUnidad(): void {
    if (!this.selectedUnit) {
      this.calculosFiltrados = [];
    } else {
      this.calculosFiltrados = this.calculosDisponibles.filter(
        (c) => c.unit === this.selectedUnit
      );
    }
    this.resultadoCombinado = null;
    this.mostrarResultado = false;
    this.guardadoExitoso = false;
    this.budgetGuardado = null;
    this.cdr.detectChanges();
  }

  private resetSelectors(keepPt = false): void {
    if (!keepPt) {
      this.selectedPt = '';
      this.ptsDisponibles = [];
    }
    this.selectedUnit = '';
    this.unidadesDisponibles = [];
    this.calculosDisponibles = [];
    this.calculosFiltrados = [];
    this.resultadoCombinado = null;
    this.mostrarResultado = false;
    this.guardadoExitoso = false;
    this.budgetGuardado = null;
    this.cdr.detectChanges();
  }

  // ── Selección de componentes ──
  toggleSeleccion(calc: CalculoSeleccionable): void {
    calc.seleccionado = !calc.seleccionado;
    this.resultadoCombinado = null;
    this.mostrarResultado = false;
    this.guardadoExitoso = false;
    this.cdr.detectChanges();
  }

  seleccionarTodos(): void {
    for (const c of this.calculosFiltrados) c.seleccionado = true;
    this.cdr.detectChanges();
  }

  deseleccionarTodos(): void {
    for (const c of this.calculosFiltrados) c.seleccionado = false;
    this.cdr.detectChanges();
  }

  get seleccionados(): CalculoSeleccionable[] {
    return this.calculosFiltrados.filter((c) => c.seleccionado);
  }

  get totalSeleccionados(): number {
    return this.seleccionados.length;
  }

  get puedeCalcular(): boolean {
    return (
      !!this.selectedEquipmentId &&
      !!this.selectedPt &&
      !!this.selectedUnit &&
      this.totalSeleccionados > 0 &&
      !this.calculando &&
      !this.guardando
    );
  }

  get puedeGuardar(): boolean {
    return (
      this.mostrarResultado &&
      this.resultadoCombinado != null &&
      this.totalSeleccionados > 0 &&
      !this.guardando &&
      !this.guardadoExitoso
    );
  }

  // ── Cálculo combinado ──
  calcular(): void {
    const seleccion = this.seleccionados;
    if (seleccion.length === 0) {
      this.alert.warning('Selecciona al menos un componente.', 'Sin selección');
      return;
    }

    this.calculando = true;
    this.cdr.detectChanges();

    try {
      const componentes = seleccion.map((c) => ({
        uncertainty: c.uncertainty,
        dof: c.dof,
        dof_inf: c.dof_inf,
      }));

      this.resultadoCombinado = this.incCal.calcularIncertidumbreCombinada({
        componentes,
      });

      this.mostrarResultado = true;
      this.guardadoExitoso = false;
      this.budgetGuardado = null;

      this.alert.success(
        `Incertidumbre combinada calculada con ${seleccion.length} componente(s).`,
        'Listo'
      );
    } catch (e: any) {
      this.alert.error(
        `Error al calcular: ${e?.message || 'error'}`,
        'Error de cálculo'
      );
    } finally {
      this.calculando = false;
      this.cdr.detectChanges();
    }
  }

  // ── Guardar presupuesto ──
  async guardar(): Promise<void> {
    if (!this.resultadoCombinado || this.seleccionados.length === 0) {
      this.alert.warning('No hay resultado para guardar.', 'Sin datos');
      return;
    }
    if (this.guardando || this.guardadoExitoso) return;

    this.guardando = true;
    this.cdr.detectChanges();

    try {
      const calcIds = this.seleccionados.map((c) => c.id);

      const body: CrearBudgetBody = {
        equipment_id: this.selectedEquipmentId,
        pt: this.selectedPt,
        u_comb: this.resultadoCombinado.uncertaintyCombinada,
        u_exp: this.resultadoCombinado.uncertaintyExpandida,
        dof: this.resultadoCombinado.dofEfectivos,
        cof_exp: this.resultadoCombinado.coefExpansion,
        calc_ids: calcIds,
        calculated_by: 'system',
        obsolete: false,
      };

      const res = await new Promise<Budget>((resolve, reject) => {
        this.budgetdb.crearBudgetConCalculos(body).subscribe({
          next: (r) => {
            if (r?.ok && r.data) resolve(r.data);
            else reject(new Error('Respuesta inválida del servidor'));
          },
          error: (err) => reject(err),
        });
      });

      this.budgetGuardado = res;
      this.guardadoExitoso = true;

      this.alert.success(
        `Presupuesto #${res.id} guardado con ${calcIds.length} cálculo(s).`,
        'Guardado'
      );

      console.log('[confpresupuesto] Guardado OK', {
        budget: res,
        calc_ids: calcIds,
      });
    } catch (e: any) {
      console.error('[confpresupuesto] Error al guardar', e);
      const detalle =
        e?.error?.message ||
        e?.error?.error ||
        e?.message ||
        'No se pudo guardar el presupuesto.';
      this.alert.error(detalle, 'Error al guardar');
    } finally {
      this.guardando = false;
      this.cdr.detectChanges();
    }
  }

  // ── Helpers de presentación ──
  fmt4(n: number | null | undefined): string {
    if (n == null || !Number.isFinite(n)) return '—';
    if (Math.abs(n) >= 1e-3) {
      return n.toFixed(4).replace(/\.?0+$/, '');
    }
    return n.toExponential(4);
  }

  fmtDof(n: number | null | undefined, inf: boolean): string {
    if (inf) return '∞';
    if (n == null || !Number.isFinite(n)) return '—';
    return n.toFixed(0);
  }

  formatearFecha(valor: unknown): string {
    if (!valor) return '—';
    const d = new Date(String(valor));
    if (Number.isNaN(d.getTime())) return String(valor);
    return d.toLocaleDateString('es-MX', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  }

  get fuentes(): FuenteIncertidumbre[] {
    if (!this.resultadoCombinado) return [];

    const seleccion = this.seleccionados;
    const total = seleccion.reduce(
      (acc, c) => acc + c.uncertainty ** 2,
      0
    );

    if (total <= 0) return [];

    return seleccion
      .map((c) => {
        const cuadrado = c.uncertainty ** 2;
        return {
          nombre: c.u_name || c.u_clave || `Cálculo #${c.id}`,
          valor: c.uncertainty,
          pesoPct: (cuadrado / total) * 100,
        };
      })
      .sort((a, b) => b.pesoPct - a.pesoPct);
  }

  trackByCalcId(_: number, c: CalculoSeleccionable): number {
    return c.id;
  }
}

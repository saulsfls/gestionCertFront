// archivo: src/app/.../confpresupuesto.ts (el path que ya tengas)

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
  BudgetConflictDetail,
  normalizarErrorBudget,
} from '../../../services/database/result/presupuestodb.service';
import {
  CombinadaOutput,
} from '../../../models/inc.cal.models';
import { DataSheet } from '../../../models/hojadatos.models';
import { fmtSig2 } from '../../../models/r.stats.util';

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
  private readonly cdr = inject(ChangeDetectorRef);

  // ── Constantes de normalización de dof ──
  private readonly DOF_INF_UMBRAL = 1e6;
  private readonly MAX_DOF_SEGURO = 999999999;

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
  toggleSeleccion(item: CalculoSeleccionable): void {
    if (this.esObsoleta(item)) {
      item.seleccionado = false;
      this.alert.warning(
        'Esta incertidumbre está marcada como obsoleta y no puede seleccionarse.',
        'No disponible'
      );
      return;
    }

    item.seleccionado = !item.seleccionado;
  }

  private limpiarObsoletosDeSeleccion(): void {
    for (const c of this.calculosFiltrados || []) {
      if (this.esObsoleta(c)) {
        c.seleccionado = false;
      }
    }

    if (Array.isArray((this as any).calculos)) {
      for (const c of (this as any).calculos) {
        if (this.esObsoleta(c)) {
          c.seleccionado = false;
        }
      }
    }
  }

  seleccionarTodos(): void {
    for (const c of this.calculosFiltrados) {
      if (!this.esObsoleta(c)) {
        c.seleccionado = true;
      }
    }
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

  // Helpers de validación de selección
  esObsoleta(item: { obsolete?: boolean | number | null } | null | undefined): boolean {
    return Boolean(item?.obsolete);
  }

  get seleccionadosVigentes() {
    return (this.seleccionados || []).filter((c) => !this.esObsoleta(c));
  }

  get hayObsoletosSeleccionados(): boolean {
    return (this.seleccionados || []).some((c) => this.esObsoleta(c));
  }

  get hayFuentesDuplicadas(): boolean {
    const vigentes = this.seleccionadosVigentes;
    const vistos = new Set<number>();

    for (const c of vigentes) {
      const uId = Number(c?.u_id);
      if (!Number.isFinite(uId) || uId <= 0) continue;
      if (vistos.has(uId)) return true;
      vistos.add(uId);
    }
    return false;
  }

  get puedeCalcular(): boolean {
    const vigentes = this.seleccionadosVigentes;
    return (
      !this.calculando &&
      !this.guardando &&
      vigentes.length > 0 &&
      !this.hayObsoletosSeleccionados &&
      !this.hayFuentesDuplicadas
    );
  }

  get puedeGuardar(): boolean {
    return (
      this.mostrarResultado &&
      this.resultadoCombinado != null &&
      this.totalSeleccionados > 0 &&
      !this.hayObsoletosSeleccionados &&
      !this.hayFuentesDuplicadas &&
      !this.guardando &&
      !this.guardadoExitoso
    );
  }

  // ── Cálculo combinado ──
  calcular(): void {
    if (this.hayObsoletosSeleccionados) {
      this.limpiarObsoletosDeSeleccion();
      this.cdr.detectChanges();
      this.alert.warning(
        'Se excluyeron incertidumbres obsoletas de la selección. Solo se pueden calcular componentes vigentes.',
        'Componentes obsoletos'
      );
      return;
    }

    if (this.hayFuentesDuplicadas) {
      this.alert.warning(
        'No puedes seleccionar más de un cálculo con la misma fuente de incertidumbre (u_id).',
        'Fuente duplicada'
      );
      return;
    }

    if (!this.puedeCalcular) {
      this.alert.warning(
        'Selecciona al menos un componente vigente para calcular.',
        'Sin selección'
      );
      return;
    }

    const seleccion = this.seleccionadosVigentes;

    this.calculando = true;
    this.cdr.detectChanges();

    try {
      const componentes = seleccion.map((c) => ({
        uncertainty: c.uncertainty,
        dof: c.dof,
        dof_inf: Boolean(c.dof_inf),
      }));

      const resultado = this.incCal.calcularIncertidumbreCombinada({
        componentes,
      });

      // Validación de finitud antes de aceptar el resultado
      const uComb = Number(resultado?.uncertaintyCombinada);
      const uExp = Number(resultado?.uncertaintyExpandida);

      if (!Number.isFinite(uComb) || !Number.isFinite(uExp)) {
        throw new Error(
          'El cálculo combinado produjo valores no finitos. Revisa las incertidumbres y grados de libertad.'
        );
      }
      if (uComb < 0 || uExp < 0) {
        throw new Error(
          'El cálculo combinado produjo valores negativos, lo cual no es válido.'
        );
      }

      this.resultadoCombinado = resultado;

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

  async guardar(): Promise<void> {
    if (!this.resultadoCombinado || this.seleccionadosVigentes.length === 0) {
      this.alert.warning('No hay resultado para guardar.', 'Sin datos');
      return;
    }
    if (this.hayObsoletosSeleccionados) {
      this.limpiarObsoletosDeSeleccion();
      this.cdr.detectChanges();
      this.alert.warning(
        'No se puede guardar un presupuesto con incertidumbres obsoletas.',
        'Componentes obsoletos'
      );
      return;
    }
    if (this.hayFuentesDuplicadas) {
      this.alert.warning(
        'No se puede guardar: hay cálculos con la misma fuente de incertidumbre (u_id).',
        'Fuente duplicada'
      );
      return;
    }
    if (this.guardando || this.guardadoExitoso || !this.puedeGuardar) return;

    this.guardando = true;
    this.cdr.detectChanges();

    try {
      const seleccion = this.seleccionadosVigentes;
      const calcIds = seleccion.map((c) => c.id);

      // ── Unidad ──
      const unidadRaw = seleccion.find((c) => c.unit)?.unit ?? '';
      const unit = String(unidadRaw).trim().slice(0, 10);

      if (!unit) {
        throw new Error('No se pudo determinar la unidad (unit) del presupuesto.');
      }

      // ── Normalización de dof para decimal(20,10) ──
      const resultadoAny = this.resultadoCombinado as unknown as Record<string, unknown>;
      const dofBruto = Number(this.resultadoCombinado.dofEfectivos);
      const flagInfinito = Boolean(resultadoAny['dofInf'] ?? resultadoAny['dof_inf']);

      let dofInf = false;
      let dof = 0;

      if (
        flagInfinito ||
        !Number.isFinite(dofBruto) ||
        dofBruto >= this.DOF_INF_UMBRAL
      ) {
        dofInf = true;
        dof = 0;
      } else if (Number.isNaN(dofBruto) || dofBruto < 0) {
        dofInf = false;
        dof = 0;
      } else if (dofBruto > this.MAX_DOF_SEGURO) {
        console.warn(
          `[confpresupuesto] dof truncado a valor seguro: ${dofBruto} -> ${this.MAX_DOF_SEGURO}`
        );
        dofInf = false;
        dof = this.MAX_DOF_SEGURO;
      } else {
        dofInf = false;
        dof = Math.floor(dofBruto);
      }

      // ── Validación final: asegurar que dof cabe en decimal(20,10) ──
      const dofFinal = Math.min(Math.max(0, Math.floor(dof)), this.MAX_DOF_SEGURO);
      if (dofFinal !== dof) {
        console.warn(`[confpresupuesto] dof ajustado: ${dof} -> ${dofFinal}`);
        dof = dofFinal;
      }

      // ── Construir body ──
      const body: CrearBudgetBody = {
        equipment_id: String(this.selectedEquipmentId ?? '').trim(),
        pt: String(this.selectedPt ?? '').trim(),
        u_comb: this.resultadoCombinado.uncertaintyCombinada,
        u_exp: this.resultadoCombinado.uncertaintyExpandida,
        dof_inf: dofInf,
        dof,
        unit,
        cof_exp: this.resultadoCombinado.coefExpansion,
        calc_ids: calcIds,
        obsolete: false,
      };

      // ── Enviar al backend ──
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
        dof_inf_enviado: dofInf ? 1 : 0,
        dof_enviado: dof,
      });
    } catch (e: any) {
      console.error('[confpresupuesto] Error al guardar', e);
      await this.manejarErrorGuardado(e);
    } finally {
      this.guardando = false;
      this.cdr.detectChanges();
    }
  }

  /**
   * Traduce los errores del backend a mensajes accionables para el usuario,
   * aprovechando code / detalles / existingBudgetId.
   */
  private async manejarErrorGuardado(err: unknown): Promise<void> {
    const info = normalizarErrorBudget(err);

    switch (info.code) {
      case 'DUPLICATE_BUDGET_SET': {
        const id = info.existingBudgetId;
        const msg = id != null
          ? `Ya existe el presupuesto #${id} con exactamente el mismo conjunto de cálculos.`
          : 'Ya existe un presupuesto vigente con exactamente el mismo conjunto de cálculos.';
        this.alert.warning(msg, 'Presupuesto duplicado');
        return;
      }

      case 'DUPLICATE_UNCERTAINTY_SOURCE': {
        const detalles = info.detalles as BudgetConflictDetail[];
        const partes = (detalles ?? [])
          .filter((d) => d && d.u_id != null)
          .map(
            (d) =>
              `u_id=${d.u_id} (calc #${d.calc_id} vs #${d.conflicto_con})`
          );
        const detalle = partes.length
          ? ` Conflictos: ${partes.join(', ')}.`
          : '';
        this.alert.warning(
          `No se pudo guardar: hay cálculos duplicados por fuente de incertidumbre.${detalle}`,
          'Fuente duplicada'
        );
        return;
      }

      case 'OBSOLETE_UNCERTAINTY': {
        this.alert.warning(
          'Uno o más cálculos seleccionados fueron marcados como obsoletos. Se recargará la lista para actualizar la selección.',
          'Cálculo obsoleto'
        );
        await this.recargarCalculosTrasConflicto();
        return;
      }

      case 'FK_NOT_FOUND': {
        this.alert.error(
          info.message ||
            'Uno de los cálculos seleccionados ya no existe. Se recargará la lista.',
          'Cálculo no encontrado'
        );
        await this.recargarCalculosTrasConflicto();
        return;
      }

      case 'INVALID_BUDGET':
      case 'INVALID_CAL_BUDGET': {
        const detalle = (info.detalles as string[] | undefined)?.length
          ? ` (${(info.detalles as string[]).join(' | ')})`
          : '';
        this.alert.error(
          `${info.message || 'Datos inválidos para guardar el presupuesto.'}${detalle}`,
          'Datos inválidos'
        );
        return;
      }

      default: {
        // Fallback: mostrar el mensaje que venga del backend
        this.alert.error(
          info.message || 'No se pudo guardar el presupuesto.',
          'Error al guardar'
        );
      }
    }
  }

  /**
   * Recarga la lista de cálculos del equipo/PT actual y limpia la selección
   * para que el usuario vuelva a elegir con datos frescos.
   */
  private async recargarCalculosTrasConflicto(): Promise<void> {
    this.resultadoCombinado = null;
    this.mostrarResultado = false;
    this.guardadoExitoso = false;
    this.budgetGuardado = null;
    this.cdr.detectChanges();

    if (this.selectedEquipmentId && this.selectedPt) {
      await this.cargarCalculos();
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

  // Dentro de la clase Confpresupuesto
  fmtSig2(n: number | null | undefined): string {
    return fmtSig2(n);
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

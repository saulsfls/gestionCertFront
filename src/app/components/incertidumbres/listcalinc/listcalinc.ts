import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';

import { AlertService } from '../../../services/core/alert.service';
import {
  IncaldbService,
  CalUncertainty,
} from '../../../services/database/result/incaldb.service';
import { HojadatosService } from '../../../services/database/home/hojadatos.service';
import { IncertidumbreService } from '../../../services/database/home/incertidumbre.service';
import { CalDataSheet } from '../../../services/database/result/incaldb.service';
import { DataSheet } from '../../../models/hojadatos.models';
import { Uncertainty } from '../../../models/incertidumbre.model';
import { fmtSig2 } from '../../../models/r.stats.util';

export interface CalculoHojaRow {
  key: string;
  calc_id: number;
  u_id: number;
  data_sheet_ids: number[];
  data_sheet_id: number | null;
  vinculos: CalDataSheet[];
  hojas: DataSheet[];
  hoja: DataSheet | null;
  incertidumbre: Uncertainty | null;
  calUncertainty: CalUncertainty;
  uncertainty: number;
  esObsoleta: boolean;
}

interface CampoResumen {
  etiqueta: string;
  valor: string;
  icono: string;
}

interface OpcionFiltro {
  key: string;
  label: string;
}

@Component({
  selector: 'app-listcalinc',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './listcalinc.html',
  styleUrl: './listcalinc.css',
})
export class Listcalinc implements OnInit {
  private readonly alert = inject(AlertService);
  private readonly incalService = inject(IncaldbService);
  private readonly hojaService = inject(HojadatosService);
  private readonly incertidumbreService = inject(IncertidumbreService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly router = inject(Router);

  filas: CalculoHojaRow[] = [];
  camposResumen: CampoResumen[] = [];
  cargando = false;
  errorCarga: string | null = null;
  hojasColapsadas: Record<string, boolean> = {};
  obsoletandoIds: Record<number, boolean> = {};

  // ── Filtros ──
  textoBusqueda = '';
  filtroTipo: 'todas' | 'porcentaje' | 'unidades' = 'todas';
  filtroEquipo = '';
  filtroPt = '';
  filtroIncertidumbre = '';

  // ── Opciones para selects ──
  equiposDisponibles: OpcionFiltro[] = [];
  ptsDisponibles: OpcionFiltro[] = [];
  incertidumbresDisponibles: OpcionFiltro[] = [];

  // ── Paginación ──
  pagina = 1;
  tamanoPagina = 50;

  keyExpandida: string | null = null;
  filaSeleccionada: CalculoHojaRow | null = null;

  ngOnInit(): void {
    this.cargarDatos();
  }

  // ── Carga ──
  cargarDatos(): void {
    this.cargando = true;
    this.errorCarga = null;
    this.cdr.detectChanges();

    Promise.all([
      this.incalService.listarCalUncertainty(),
      this.incalService.listar(),
    ])
      .then(([calculos, vinculos]: [CalUncertainty[], CalDataSheet[]]) => {
        if (!calculos || calculos.length === 0) {
          this.filas = [];
          this.camposResumen = [];
          this.actualizarOpcionesFiltro();
          this.cargando = false;
          this.cdr.detectChanges();
          this.alert.info(
            'No hay cálculos de incertidumbre registrados todavía.',
            'Sin datos'
          );
          return;
        }
        this.enriquecerFilas(calculos, vinculos ?? []);
      })
      .catch((err) => {
        this.cargando = false;
        this.cdr.detectChanges();
        const msg =
          (err as any)?.error?.message ||
          'Error al conectar con la base de datos.';
        this.errorCarga = msg;
        this.alert.error(msg, 'Error al cargar cálculos');
      });
  }

  private enriquecerFilas(
    calculos: CalUncertainty[],
    vinculos: CalDataSheet[]
  ): void {
    const vinculosPorCalc = new Map<number, CalDataSheet[]>();
    for (const v of vinculos) {
      const lista = vinculosPorCalc.get(v.calc_id) ?? [];
      lista.push(v);
      vinculosPorCalc.set(v.calc_id, lista);
    }

    const hojaIds = Array.from(
      new Set(vinculos.map((v) => v.data_sheet_id).filter((id) => id != null))
    );

    const hojas$ = hojaIds.length
      ? forkJoin(
          hojaIds.map((id) =>
            this.hojaService.obtenerPorId(id).pipe(catchError(() => of(null)))
          )
        )
      : of([]);

    const incs$ = this.incertidumbreService.listar(true).pipe(
      catchError(() => of({ ok: false, data: [] } as any))
    );

    forkJoin({ hojas: hojas$, incs: incs$ }).subscribe({
      next: ({ hojas, incs }) => {
        const hojaMap = new Map<number, DataSheet>();
        (hojas as (DataSheet | null)[]).forEach((h) => {
          if (h) hojaMap.set(h.id, h);
        });

        const incMap = new Map<number, Uncertainty>();
        ((incs as any)?.data ?? []).forEach((i: Uncertainty) => {
          incMap.set(i.id, i);
        });

        this.filas = calculos
          .map((calc) =>
            this.construirFila(
              calc,
              vinculosPorCalc.get(calc.id) ?? [],
              hojaMap,
              incMap
            )
          )
          .sort((a, b) => b.calc_id - a.calc_id);

        this.actualizarOpcionesFiltro();
        this.cargando = false;
        this.cdr.detectChanges();

        this.alert.success(
          `Se cargaron ${this.filas.length} cálculo${
            this.filas.length === 1 ? '' : 's'
          } de incertidumbre.`,
          'Lista actualizada'
        );
      },
      error: (err) => {
        this.cargando = false;
        this.cdr.detectChanges();
        this.alert.error(
          (err as any)?.error?.message ||
            'Error al enriquecer los datos de cálculos.',
          'Error al cargar'
        );
      },
    });
  }

  private construirFila(
    calc: CalUncertainty,
    vinculosCalc: CalDataSheet[],
    hojaMap: Map<number, DataSheet>,
    incMap: Map<number, Uncertainty>
  ): CalculoHojaRow {
    const hojaIds = Array.from(
      new Set(vinculosCalc.map((v) => v.data_sheet_id).filter((id) => id != null))
    );
    const hojas = hojaIds
      .map((id) => hojaMap.get(id))
      .filter((h): h is DataSheet => Boolean(h));

    const uncertaintyNum = Number(calc.uncertainty);
    const esObsoleta = Boolean(calc.obsolete);

    return {
      key: `calc-${calc.id}`,
      calc_id: calc.id,
      u_id: calc.u_id,
      data_sheet_ids: hojaIds,
      data_sheet_id: hojaIds[0] ?? null,
      vinculos: vinculosCalc,
      hojas,
      hoja: hojas[0] ?? null,
      incertidumbre: incMap.get(calc.u_id) ?? null,
      calUncertainty: calc,
      uncertainty: isNaN(uncertaintyNum) ? 0 : uncertaintyNum,
      esObsoleta,
    };
  }

  // ── Opciones dinámicas de filtro ──
  private actualizarOpcionesFiltro(): void {
    const equipos = new Set<string>();
    const pts = new Set<string>();
    const incs = new Map<string, string>();

    for (const f of this.filas) {
      const eq = String(f.calUncertainty.equipment_id ?? '').trim();
      if (eq) equipos.add(eq);

      const pt = String(f.calUncertainty.pt ?? '').trim();
      if (pt) pts.add(pt);

      const uId = String(f.u_id);
      const nombre = f.incertidumbre?.name ?? `U${f.u_id}`;
      incs.set(uId, `${uId} — ${nombre}`);
    }

    this.equiposDisponibles = Array.from(equipos)
      .sort((a, b) => a.localeCompare(b, 'es'))
      .map((e) => ({ key: e, label: e }));

    this.ptsDisponibles = Array.from(pts)
      .sort((a, b) => a.localeCompare(b, 'es'))
      .map((p) => ({ key: p, label: p }));

    this.incertidumbresDisponibles = Array.from(incs.entries())
      .sort((a, b) => a[1].localeCompare(b[1], 'es'))
      .map(([key, label]) => ({ key, label }));
  }

  // ── Clasificación por unidad ──
  private esPorcentaje(f: CalculoHojaRow): boolean {
    const u = String(f.calUncertainty.unit ?? '').trim();
    return u === '%';
  }

  // ── Filtro reactivo ──
  get filasFiltradas(): CalculoHojaRow[] {
    const t = this.textoBusqueda.toLowerCase().trim();
    const eq = this.filtroEquipo.trim();
    const pt = this.filtroPt.trim();
    const inc = this.filtroIncertidumbre.trim();

    return this.filas.filter((f) => {
      // 1) Filtro por unidad
      const pct = this.esPorcentaje(f);
      if (this.filtroTipo === 'porcentaje' && !pct) return false;
      if (this.filtroTipo === 'unidades' && pct) return false;

      // 2) Filtros select
      if (eq && String(f.calUncertainty.equipment_id ?? '') !== eq) return false;
      if (pt && String(f.calUncertainty.pt ?? '') !== pt) return false;
      if (inc && String(f.u_id) !== inc) return false;

      // 3) Búsqueda de texto
      if (!t) return true;
      const hojasTexto = f.data_sheet_ids.join(',').toLowerCase();
      const unit = String(f.calUncertainty.unit ?? '').toLowerCase();
      return (
        String(f.calc_id).includes(t) ||
        String(f.u_id).includes(t) ||
        hojasTexto.includes(t) ||
        unit.includes(t) ||
        (f.calUncertainty.equipment_id?.toLowerCase().includes(t) ?? false) ||
        (f.calUncertainty.pt?.toLowerCase().includes(t) ?? false) ||
        (f.incertidumbre?.clave?.toLowerCase().includes(t) ?? false) ||
        (f.incertidumbre?.name?.toLowerCase().includes(t) ?? false)
      );
    });
  }

  get totalPaginas(): number {
    return Math.max(1, Math.ceil(this.filasFiltradas.length / this.tamanoPagina));
  }

  get filasPaginadas(): CalculoHojaRow[] {
    const inicio = (this.pagina - 1) * this.tamanoPagina;
    return this.filasFiltradas.slice(inicio, inicio + this.tamanoPagina);
  }

  get resumenFiltros(): string {
    const partes: string[] = [];
    if (this.filtroTipo !== 'todas') {
      partes.push(
        this.filtroTipo === 'porcentaje' ? 'unidad = %' : 'unidad ≠ %'
      );
    }
    if (this.filtroEquipo) partes.push(`equipo = ${this.filtroEquipo}`);
    if (this.filtroPt) partes.push(`PT = ${this.filtroPt}`);
    if (this.filtroIncertidumbre) {
      const opt = this.incertidumbresDisponibles.find(
        (o) => o.key === this.filtroIncertidumbre
      );
      partes.push(`incertidumbre = ${opt?.label ?? this.filtroIncertidumbre}`);
    }
    if (this.textoBusqueda.trim()) partes.push(`"${this.textoBusqueda.trim()}"`);
    return partes.join(' · ');
  }

  limpiarFiltros(): void {
    this.textoBusqueda = '';
    this.filtroTipo = 'todas';
    this.filtroEquipo = '';
    this.filtroPt = '';
    this.filtroIncertidumbre = '';
    this.pagina = 1;
    this.cdr.detectChanges();
  }

  onFiltroChange(): void {
    this.pagina = 1;
    this.cdr.detectChanges();
  }

  irPagina(p: number): void {
    if (p < 1 || p > this.totalPaginas) return;
    this.pagina = p;
    this.cdr.detectChanges();
  }

  anterior(): void {
    this.irPagina(this.pagina - 1);
  }
  siguiente(): void {
    this.irPagina(this.pagina + 1);
  }

  trackByKey(_: number, item: CalculoHojaRow): string {
    return item.key;
  }

  // ── Detalle / acciones (sin cambios) ──
  toggleDetalle(key: string, fila: CalculoHojaRow): void {
    if (this.keyExpandida === key) {
      this.keyExpandida = null;
      this.filaSeleccionada = null;
      this.camposResumen = [];
    } else {
      this.keyExpandida = key;
      this.filaSeleccionada = fila;
      this.camposResumen = this.construirCamposResumen(fila);
    }
  }

  private construirCamposResumen(f: CalculoHojaRow): CampoResumen[] {
    const hojasTexto =
      f.data_sheet_ids.length > 0 ? f.data_sheet_ids.join(', ') : '—';
    const fechaRef = f.vinculos[0]?.calculated_at ?? f.calUncertainty.created_at;

    return [
      { etiqueta: 'ID Cálculo', valor: String(f.calc_id), icono: 'bi-hash' },
      {
        etiqueta: 'Hojas de datos',
        valor: hojasTexto,
        icono: 'bi-file-earmark-spreadsheet',
      },
      {
        etiqueta: 'Id del equipo',
        valor: f.calUncertainty.equipment_id || f.hoja?.equipment_id || '—',
        icono: 'bi-cpu',
      },
      {
        etiqueta: 'Procedimiento Tecnico (PT)',
        valor: f.calUncertainty.pt || f.hoja?.pt || '—',
        icono: 'bi-geo-alt',
      },
      {
        etiqueta: 'ID de incertidumbre',
        valor: String(f.u_id),
        icono: 'bi-upc-scan',
      },
      {
        etiqueta: 'Nombre incertidumbre',
        valor: f.incertidumbre?.name ?? '—',
        icono: 'bi-tag',
      },
      {
        etiqueta: 'Tipo',
        valor: f.incertidumbre?.type ?? '—',
        icono: 'bi-diagram-3',
      },
      {
        etiqueta: 'Distribución',
        valor: f.incertidumbre?.distribution ?? '—',
        icono: 'bi-bar-chart',
      },
      {
        etiqueta: 'Unidad',
        valor: f.calUncertainty.unit ?? '—',
        icono: 'bi-rulers',
      },
      {
        etiqueta: 'Grados de libertad',
        valor: this.helpergl(f.calUncertainty.dof),
        icono: 'bi-graph-up-arrow',
      },
      {
        etiqueta: 'Fecha de cálculo',
        valor: this.formatearFecha(fechaRef),
        icono: 'bi-calendar-check',
      },
    ];
  }

  helpergl( n:number ): string{
    if(n===0){
      return '∞';
    }
    else{
      return n.toString();
    }
  }

  async marcarComoObsoleta(fila: CalculoHojaRow): Promise<void> {
    if (!fila?.calc_id) {
      this.alert.warning(
        'No se encontró el identificador del cálculo.',
        'Sin cálculo'
      );
      return;
    }

    if (fila.esObsoleta) {
      this.alert.info(
        `El cálculo #${fila.calc_id} ya está marcado como obsoleto.`,
        'Sin cambios'
      );
      return;
    }

    if (this.obsoletandoIds[fila.calc_id]) return;

    const ok = await this.alert.confirm(
      `¿Realmente deseas convertir en obsoleto el cálculo #${fila.calc_id}?`,
      'Marcar cálculo como obsoleto',
      {
        type: 'warning',
        confirmText: 'Sí, marcar obsoleto',
        cancelText: 'Cancelar',
        dismissible: false,
      }
    );
    if (!ok) return;

    this.ejecutarMarcarObsoleta(fila);
  }

  private ejecutarMarcarObsoleta(fila: CalculoHojaRow): void {
    this.obsoletandoIds[fila.calc_id] = true;
    this.cdr.detectChanges();

    this.incalService
      .obsoletarCalUncertainty(fila.calc_id)
      .then((actualizado) => {
        fila.esObsoleta = true;
        fila.calUncertainty = {
          ...fila.calUncertainty,
          ...(actualizado ?? {}),
          obsolete: true,
        };

        if (this.filaSeleccionada?.key === fila.key) {
          this.camposResumen = this.construirCamposResumen(fila);
        }

        this.alert.success(
          `El cálculo #${fila.calc_id} se marcó como obsoleto.`,
          'Actualizado'
        );
      })
      .catch((err) => {
        const msg =
          (err as any)?.error?.message ||
          'No se pudo marcar el cálculo como obsoleto.';
        this.alert.error(msg, 'Error al actualizar');
      })
      .finally(() => {
        this.obsoletandoIds[fila.calc_id] = false;
        this.cdr.detectChanges();
      });
  }

  verIncertidumbre(fila: CalculoHojaRow): void {
    if (!fila?.u_id) {
      this.alert.warning(
        'Este cálculo no tiene una incertidumbre asociada.',
        'Sin incertidumbre'
      );
      return;
    }
    this.router.navigate(['/incertidumbre-view', fila.u_id]);
  }

  observarHoja(fila: CalculoHojaRow, hojaId?: number): void {
    const targetId = hojaId ?? fila?.data_sheet_id;
    if (!targetId) {
      this.alert.warning(
        'Este cálculo no tiene una hoja de datos asociada.',
        'Sin hoja'
      );
      return;
    }
    this.router.navigate(['/hoja-datos-view', targetId]);
  }

  recargar(): void {
    this.filas = [];
    this.camposResumen = [];
    this.keyExpandida = null;
    this.filaSeleccionada = null;
    this.pagina = 1;
    this.cargarDatos();
  }

  formatearNumero(n: number | null | undefined): string {
    if (n == null || isNaN(Number(n))) return '—';
    const num = Number(n);
    if (num === 0) return '0';
    if (Math.abs(num) < 0.001 || Math.abs(num) >= 10000) {
      return num.toExponential(4);
    }
    return num.toFixed(6).replace(/\.?0+$/, '');
  }

  formatearFecha(fecha?: string): string {
    if (!fecha) return '—';
    const d = new Date(fecha);
    if (isNaN(d.getTime())) return fecha;
    return d.toLocaleDateString('es-MX', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  }

  fmtSig2(n: number | null | undefined): string {
    return fmtSig2(n);
  }
}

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
import { CalDataSheet } from '../../../services/database/result/cal.data.sheet.model';
import { DataSheet } from '../../../models/hojadatos.models';
import { Uncertainty } from '../../../models/incertidumbre.model';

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

  textoBusqueda = '';
  filtroTipo: 'todos' | 'con-hoja' | 'sin-hoja' = 'todos';

  keyExpandida: string | null = null;
  filaSeleccionada: CalculoHojaRow | null = null;

  ngOnInit(): void {
    this.cargarDatos();
  }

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

  get filasFiltradas(): CalculoHojaRow[] {
    return this.filas.filter((f) => {
      const tieneHojas = f.data_sheet_ids.length > 0;
      if (this.filtroTipo === 'con-hoja' && !tieneHojas) return false;
      if (this.filtroTipo === 'sin-hoja' && tieneHojas) return false;
      if (!this.textoBusqueda.trim()) return true;

      const t = this.textoBusqueda.toLowerCase().trim();
      const hojasTexto = f.data_sheet_ids.join(',').toLowerCase();
      return (
        String(f.calc_id).includes(t) ||
        String(f.u_id).includes(t) ||
        hojasTexto.includes(t) ||
        (f.calUncertainty.equipment_id?.toLowerCase().includes(t) ?? false) ||
        (f.calUncertainty.pt?.toLowerCase().includes(t) ?? false) ||
        (f.incertidumbre?.clave?.toLowerCase().includes(t) ?? false) ||
        (f.incertidumbre?.name?.toLowerCase().includes(t) ?? false)
      );
    });
  }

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
      {
        etiqueta: 'ID Cálculo',
        valor: String(f.calc_id),
        icono: 'bi-hash',
      },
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
        etiqueta: 'Valor de incertidumbre',
        valor: this.formatearNumero(f.uncertainty),
        icono: 'bi-graph-up-arrow',
      },
      {
        etiqueta: 'Fecha de cálculo',
        valor: this.formatearFecha(fechaRef),
        icono: 'bi-calendar-check',
      },
    ];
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

  trackByKey(_: number, item: CalculoHojaRow): string {
    return item.key;
  }
}

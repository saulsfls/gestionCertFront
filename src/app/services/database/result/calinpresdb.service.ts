// archivo: presupuesto.db.service.ts

import { Injectable, inject, signal } from '@angular/core';
import { HttpClient, HttpParams, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../../environment/environment';
import { AuthService } from '../../auth/auth.service';
import { CalUncertainty } from './incaldb.service';

// ── Interfaces para budget ──

export interface Budget {
  id: number;
  equipment_id: string;
  pt: string;
  u_comb: number;
  u_exp: number;
  dof: number;
  cof_exp: number;
  calculated_by: string | null;
  created_at: string;
  obsolete: boolean;
  calculos: CalUncertainty[];
}

export interface CrearBudgetInput {
  equipment_id: string;
  pt: string;
  u_comb: number;
  u_exp: number;
  dof: number;
  cof_exp: number;
  calc_ids?: number[];
  calc_id?: number;
  obsolete?: boolean;
}

export interface ActualizarBudgetInput {
  u_comb?: number;
  u_exp?: number;
  dof?: number;
  cof_exp?: number;
  obsolete?: boolean;
  calc_ids?: number[];
}

// ── Interfaces para tabla puente cal_budget ──

export interface CalBudget {
  budget_id: number;
  calc_id: number;
  equipment_id?: string;
  pt?: string;
  u_comb?: number;
  u_exp?: number;
  budget_dof?: number;
  cof_exp?: number;
  budget_obsolete?: boolean;
  u_id?: number | null;
  u_clave?: string | null;
  u_name?: string | null;
  u_type?: string | null;
  uncertainty?: number;
  dof?: number;
  dof_inf?: boolean;
  unit?: string | null;
  calc_obsolete?: boolean;
  calculated_by?: string | null;
  created_at?: string;
}

export interface CalBudgetGuardarResultadoResponse {
  ok: boolean;
  status: string;
  budget_id: number;
  calc_ids?: number[];
  calc_id?: number;
  insertados?: number;
  yaExistia: boolean;
}

export interface ApiResponse<T> {
  ok: boolean;
  total?: number;
  data: T;
  message?: string;
  code?: string;
  detalles?: string[];
}

@Injectable({ providedIn: 'root' })
export class PresupuestoDbService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);

  private readonly baseBudget = environment.apiPresupuesto;
  private readonly baseCalBudget = environment.apiCalIncPresupuesto;

  readonly ultimoPresupuesto = signal<Budget | null>(null);
  readonly ultimoVinculo = signal<CalBudgetGuardarResultadoResponse | null>(null);
  readonly guardando = signal<boolean>(false);
  readonly ultimoError = signal<string | null>(null);

  private currentActor(): string {
    const user = this.auth.getUser();
    const id = user?.username?.trim();
    return id && id.length > 0 ? id : 'system';
  }

  private normalizarIds(ids: number[] = []): number[] {
    return Array.from(
      new Set(
        (ids ?? [])
          .map((id) => Number(id))
          .filter((id) => Number.isFinite(id) && id > 0)
      )
    ).sort((a, b) => a - b);
  }

  // ════════════════════════════════════════════════════════════════
  //  CRUD DE PRESUPUESTO (budget) -> environment.apiPresupuesto
  // ════════════════════════════════════════════════════════════════

  /**
   * POST /api/presupuesto/nuevo
   * Crea el presupuesto en `budget` y sus vínculos en `cal_budget`.
   */
  async crearBudget(input: CrearBudgetInput): Promise<Budget> {
    this.guardando.set(true);
    this.ultimoError.set(null);

    const calcIds = this.normalizarIds(
      Array.isArray(input.calc_ids)
        ? input.calc_ids
        : input.calc_id != null
          ? [input.calc_id]
          : []
    );

    const body: Record<string, unknown> = {
      equipment_id: input.equipment_id,
      pt: input.pt,
      u_comb: input.u_comb,
      u_exp: input.u_exp,
      dof: input.dof,
      cof_exp: input.cof_exp,
      calc_ids: calcIds,
      obsolete: input.obsolete ? 1 : 0,
      calculated_by: this.currentActor(),
    };

    try {
      const res = await firstValueFrom(
        this.http.post<ApiResponse<Budget>>(`${this.baseBudget}/nuevo`, body)
      );
      this.ultimoPresupuesto.set(res.data);
      return res.data;
    } catch (err) {
      this.ultimoError.set(this.toMensaje(err));
      throw err;
    } finally {
      this.guardando.set(false);
    }
  }

  /**
   * GET /api/presupuesto
   * Lista presupuestos con filtros opcionales.
   */
  async listarBudgets(filtros?: {
    equipment_id?: string;
    pt?: string;
    obsolete?: boolean;
    incluirCalculos?: boolean;
  }): Promise<Budget[]> {
    let params = new HttpParams();
    if (filtros?.equipment_id) {
      params = params.set('equipment_id', filtros.equipment_id);
    }
    if (filtros?.pt) {
      params = params.set('pt', filtros.pt);
    }
    if (filtros?.obsolete != null) {
      params = params.set('obsolete', String(filtros.obsolete));
    }
    if (filtros?.incluirCalculos != null) {
      params = params.set('incluirCalculos', String(filtros.incluirCalculos));
    }

    const res = await firstValueFrom(
      this.http.get<ApiResponse<Budget[]>>(this.baseBudget, { params })
    );
    return res.data;
  }

  /**
   * GET /api/presupuesto/:id
   */
  async obtenerBudget(id: number): Promise<Budget | null> {
    try {
      const res = await firstValueFrom(
        this.http.get<ApiResponse<Budget>>(`${this.baseBudget}/${id}`)
      );
      return res.data;
    } catch (err) {
      if (err instanceof HttpErrorResponse && err.status === 404) return null;
      throw err;
    }
  }

  /**
   * PATCH /api/presupuesto/:id
   */
  async actualizarBudget(
    id: number,
    cambios: ActualizarBudgetInput
  ): Promise<Budget> {
    this.guardando.set(true);
    this.ultimoError.set(null);

    const body: Record<string, unknown> = {
      calculated_by: this.currentActor(),
    };

    if (cambios.u_comb !== undefined) body['u_comb'] = cambios.u_comb;
    if (cambios.u_exp !== undefined) body['u_exp'] = cambios.u_exp;
    if (cambios.dof !== undefined) body['dof'] = cambios.dof;
    if (cambios.cof_exp !== undefined) body['cof_exp'] = cambios.cof_exp;
    if (cambios.obsolete !== undefined) body['obsolete'] = cambios.obsolete ? 1 : 0;
    if (cambios.calc_ids !== undefined) {
      body['calc_ids'] = this.normalizarIds(cambios.calc_ids);
    }

    try {
      const res = await firstValueFrom(
        this.http.patch<ApiResponse<Budget>>(`${this.baseBudget}/${id}`, body)
      );
      this.ultimoPresupuesto.set(res.data);
      return res.data;
    } catch (err) {
      this.ultimoError.set(this.toMensaje(err));
      throw err;
    } finally {
      this.guardando.set(false);
    }
  }

  /**
   * PUT /api/presupuesto/:id/obsoletar
   * Marca el presupuesto como obsoleto (soft delete).
   */
  async obsoletarBudget(id: number): Promise<Budget> {
    this.guardando.set(true);
    this.ultimoError.set(null);

    const body = {
      calculated_by: this.currentActor(),
    };

    try {
      const res = await firstValueFrom(
        this.http.put<ApiResponse<Budget>>(
          `${this.baseBudget}/${id}/obsoletar`,
          body
        )
      );
      this.ultimoPresupuesto.set(res.data);
      return res.data;
    } catch (err) {
      this.ultimoError.set(this.toMensaje(err));
      throw err;
    } finally {
      this.guardando.set(false);
    }
  }

  /**
   * DELETE /api/presupuesto/:id/eliminar
   */
  async eliminarBudget(id: number): Promise<Budget | null> {
    try {
      const res = await firstValueFrom(
        this.http.delete<ApiResponse<Budget>>(
          `${this.baseBudget}/${id}/eliminar`
        )
      );
      return res.data;
    } catch (err) {
      if (err instanceof HttpErrorResponse && err.status === 404) return null;
      throw err;
    }
  }


  async crearVinculo(
    budgetId: number,
    calcId: number
  ): Promise<CalBudgetGuardarResultadoResponse> {
    this.guardando.set(true);
    this.ultimoError.set(null);

    const body = {
      budget_id: budgetId,
      calc_id: calcId,
      calculated_by: this.currentActor(),
    };

    try {
      const res = await firstValueFrom(
        this.http.post<ApiResponse<CalBudgetGuardarResultadoResponse>>(
          `${this.baseCalBudget}/nuevo`,
          body
        )
      );
      this.ultimoVinculo.set(res.data);
      return res.data;
    } catch (err) {
      this.ultimoError.set(this.toMensaje(err));
      throw err;
    } finally {
      this.guardando.set(false);
    }
  }

  /**
   * POST /api/cal-inc-presupuesto/guardar-resultado
   * Asocia uno o varios `calc_ids` a un `budget_id`.
   */
  async guardarCalculosPresupuesto(
    budgetId: number,
    calcIds: number[]
  ): Promise<CalBudgetGuardarResultadoResponse> {
    this.guardando.set(true);
    this.ultimoError.set(null);

    const body = {
      budget_id: budgetId,
      calc_ids: this.normalizarIds(calcIds),
      calculated_by: this.currentActor(),
    };

    try {
      const res = await firstValueFrom(
        this.http.post<ApiResponse<CalBudgetGuardarResultadoResponse>>(
          `${this.baseCalBudget}/guardar-resultado`,
          body
        )
      );
      this.ultimoVinculo.set(res.data);
      return res.data;
    } catch (err) {
      this.ultimoError.set(this.toMensaje(err));
      throw err;
    } finally {
      this.guardando.set(false);
    }
  }

  /**
   * GET /api/cal-inc-presupuesto
   */
  async listarVinculos(): Promise<CalBudget[]> {
    const res = await firstValueFrom(
      this.http.get<ApiResponse<CalBudget[]>>(this.baseCalBudget)
    );
    return res.data;
  }

  /**
   * GET /api/cal-inc-presupuesto/presupuesto/:budget_id
   */
  async listarPorPresupuesto(budgetId: number): Promise<CalBudget[]> {
    const res = await firstValueFrom(
      this.http.get<ApiResponse<CalBudget[]>>(
        `${this.baseCalBudget}/presupuesto/${budgetId}`
      )
    );
    return res.data;
  }

  /**
   * GET /api/cal-inc-presupuesto/calculo/:calc_id
   */
  async listarPorCalculo(calcId: number): Promise<CalBudget[]> {
    const res = await firstValueFrom(
      this.http.get<ApiResponse<CalBudget[]>>(
        `${this.baseCalBudget}/calculo/${calcId}`
      )
    );
    return res.data;
  }

  /**
   * GET /api/cal-inc-presupuesto/:budget_id/:calc_id
   */
  async obtenerVinculo(
    budgetId: number,
    calcId: number
  ): Promise<CalBudget | null> {
    try {
      const res = await firstValueFrom(
        this.http.get<ApiResponse<CalBudget>>(
          `${this.baseCalBudget}/${budgetId}/${calcId}`
        )
      );
      return res.data;
    } catch (err) {
      if (err instanceof HttpErrorResponse && err.status === 404) return null;
      throw err;
    }
  }

  /**
   * PUT /api/cal-inc-presupuesto/presupuesto/:budget_id/reemplazar
   * Reemplaza el conjunto de cálculos asociados a un presupuesto.
   */
  async reemplazarCalculos(
    budgetId: number,
    calcIds: number[],
    actualizarActor = false
  ): Promise<CalBudget[]> {
    this.guardando.set(true);
    this.ultimoError.set(null);

    const body = {
      calc_ids: this.normalizarIds(calcIds),
      actualizar_actor: actualizarActor,
      calculated_by: this.currentActor(),
    };

    try {
      const res = await firstValueFrom(
        this.http.put<ApiResponse<CalBudget[]>>(
          `${this.baseCalBudget}/presupuesto/${budgetId}/reemplazar`,
          body
        )
      );
      return res.data;
    } catch (err) {
      this.ultimoError.set(this.toMensaje(err));
      throw err;
    } finally {
      this.guardando.set(false);
    }
  }

  /**
   * DELETE /api/cal-inc-presupuesto/:budget_id/:calc_id/eliminar
   */
  async eliminarVinculo(
    budgetId: number,
    calcId: number
  ): Promise<CalBudget | null> {
    try {
      const res = await firstValueFrom(
        this.http.delete<ApiResponse<CalBudget>>(
          `${this.baseCalBudget}/${budgetId}/${calcId}/eliminar`
        )
      );
      return res.data;
    } catch (err) {
      if (err instanceof HttpErrorResponse && err.status === 404) return null;
      throw err;
    }
  }

  // ── Helper de errores ──

  private toMensaje(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
      const body = err.error as Partial<ApiResponse<unknown>> | null;
      return body?.message ?? `Error HTTP ${err.status}`;
    }
    return err instanceof Error ? err.message : 'Error desconocido';
  }
}

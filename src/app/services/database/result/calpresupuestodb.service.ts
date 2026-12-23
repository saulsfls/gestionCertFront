// archivo: src/app/services/calpresupuestodb.service.ts

import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';

/** Tipos base ─────────────────────────────────────────────── */

export interface CalBudgetVinculo {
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
  u_clave?: string;
  u_name?: string;
  u_type?: string;
  uncertainty?: number;
  dof?: number;
  dof_inf?: boolean;
  unit?: string;
  calc_obsolete?: boolean;
  calculated_by?: string;
  created_at?: string;
}

export interface CrearCalBudgetBody {
  budget_id: number;
  calc_id: number;
}

export interface GuardarResultadoBody {
  budget_id: number;
  calc_ids?: number[];
  calc_id?: number;
}

export interface ReemplazarCalculosBody {
  calc_ids: number[];
  calculated_by?: string;
  actor_id?: string;
  updated_by?: string;
  username?: string;
  user?: string;
  actualizar_actor?: boolean;
}

export interface CrearCalBudgetResponse {
  ok: boolean;
  status: 'correcto';
  budget_id: number;
  calc_id: number;
  yaExistia: boolean;
}

export interface GuardarResultadoResponse {
  ok: boolean;
  status: 'correcto';
  budget_id: number;
  calc_ids: number[];
  insertados: number;
  yaExistia: boolean;
}

export interface ApiListResponse<T> {
  ok: boolean;
  total: number;
  data: T[];
}

export interface ApiItemResponse<T> {
  ok: boolean;
  data: T;
}

/** Servicio ──────────────────────────────────────────────── */

@Injectable({ providedIn: 'root' })
export class CalpresupuestodbService {
  private readonly http = inject(HttpClient);

  /**
   * Base URL del router `routes.cal.inc.presupuesto.js`.
   * Ajusta según tu configuración de API (environment.apiUrl).
   */
  private readonly baseUrl = '/api/cal-budget';

  // ── POST /nuevo ──────────────────────────────────────────
  /** Crea un vínculo individual en `cal_budget`: { budget_id, calc_id } */
  crearCalBudget(body: CrearCalBudgetBody): Observable<ApiItemResponse<CrearCalBudgetResponse>> {
    return this.http.post<ApiItemResponse<CrearCalBudgetResponse>>(
      `${this.baseUrl}/nuevo`,
      body
    );
  }

  // ── POST /guardar-resultado ──────────────────────────────
  /** Asocia uno o varios cálculos (`calc_ids` o `calc_id`) a un `budget_id` */
  guardarResultadoPresupuesto(
    body: GuardarResultadoBody
  ): Observable<ApiItemResponse<GuardarResultadoResponse>> {
    return this.http.post<ApiItemResponse<GuardarResultadoResponse>>(
      `${this.baseUrl}/guardar-resultado`,
      body
    );
  }

  // ── GET / ────────────────────────────────────────────────
  /** Lista todos los vínculos `cal_budget` */
  obtenerCalBudgets(): Observable<ApiListResponse<CalBudgetVinculo>> {
    return this.http.get<ApiListResponse<CalBudgetVinculo>>(`${this.baseUrl}/`);
  }

  // ── GET /presupuesto/:budget_id ──────────────────────────
  /** Obtiene los cálculos asociados a un presupuesto */
  obtenerCalBudgetsPorPresupuesto(
    budgetId: number
  ): Observable<ApiListResponse<CalBudgetVinculo>> {
    return this.http.get<ApiListResponse<CalBudgetVinculo>>(
      `${this.baseUrl}/presupuesto/${budgetId}`
    );
  }

  // ── GET /calculo/:calc_id ────────────────────────────────
  /** Obtiene los presupuestos que utilizan un cálculo específico */
  obtenerCalBudgetsPorCalculo(
    calcId: number
  ): Observable<ApiListResponse<CalBudgetVinculo>> {
    return this.http.get<ApiListResponse<CalBudgetVinculo>>(
      `${this.baseUrl}/calculo/${calcId}`
    );
  }

  // ── GET /:budget_id/:calc_id ─────────────────────────────
  /** Consulta un vínculo exacto */
  obtenerCalBudget(
    budgetId: number,
    calcId: number
  ): Observable<ApiItemResponse<CalBudgetVinculo>> {
    return this.http.get<ApiItemResponse<CalBudgetVinculo>>(
      `${this.baseUrl}/${budgetId}/${calcId}`
    );
  }

  // ── PUT /presupuesto/:budget_id/reemplazar ───────────────
  /** Reemplaza el conjunto de cálculos de un presupuesto */
  reemplazarCalculosPresupuesto(
    budgetId: number,
    body: ReemplazarCalculosBody
  ): Observable<ApiListResponse<CalBudgetVinculo>> {
    return this.http.put<ApiListResponse<CalBudgetVinculo>>(
      `${this.baseUrl}/presupuesto/${budgetId}/reemplazar`,
      body
    );
  }

  // ── DELETE /:budget_id/:calc_id/eliminar ─────────────────
  /** Elimina un vínculo específico entre presupuesto y cálculo */
  eliminarCalBudget(
    budgetId: number,
    calcId: number
  ): Observable<ApiItemResponse<CalBudgetVinculo>> {
    return this.http.delete<ApiItemResponse<CalBudgetVinculo>>(
      `${this.baseUrl}/${budgetId}/${calcId}/eliminar`
    );
  }
}

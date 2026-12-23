// archivo: src/app/services/presupuestodb.service.ts

import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';

/** Tipos base ─────────────────────────────────────────────── */

export interface CalculoAsociado {
  id: number;
  u_id: number;
  u_clave?: string;
  u_name?: string;
  u_type?: string;
  equipment_id?: string;
  pt?: string;
  dof_inf?: boolean;
  dof?: number;
  uncertainty?: number;
  unit?: string;
  obsolete?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface Budget {
  id: number;
  equipment_id: string;
  pt: string;
  u_comb: number | null;
  u_exp: number | null;
  dof: number | null;
  cof_exp: number | null;
  calculated_by?: string;
  created_at?: string;
  obsolete: boolean;
  calculos?: CalculoAsociado[];
}

export interface CrearBudgetBody {
  equipment_id: string;
  pt: string;
  u_comb: number;
  u_exp: number;
  dof: number;
  cof_exp: number;
  calc_ids?: number[];
  calc_id?: number;
  calculated_by?: string;
  created_by?: string;
  actor_id?: string;
  updated_by?: string;
  username?: string;
  user?: string;
  obsolete?: boolean;
}

export interface FiltrosBudgets {
  equipment_id?: string;
  pt?: string;
  obsolete?: boolean;
  incluirCalculos?: boolean;
}

export interface ActualizarBudgetBody {
  u_comb?: number;
  u_exp?: number;
  dof?: number;
  cof_exp?: number;
  obsolete?: boolean;
  calc_ids?: number[];
  calculated_by?: string;
  actor_id?: string;
  updated_by?: string;
  username?: string;
  user?: string;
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
export class PresupuestodbService {
  private readonly http = inject(HttpClient);

  /**
   * Base URL del router `routes.budget.js`.
   * Ajusta según tu configuración de API (environment.apiUrl).
   */
  private readonly baseUrl = '/api/budget';

  // ── POST /nuevo ──────────────────────────────────────────
  /** Crea el presupuesto en `budget` y sus vínculos en `cal_budget` */
  crearBudgetConCalculos(body: CrearBudgetBody): Observable<ApiItemResponse<Budget>> {
    return this.http.post<ApiItemResponse<Budget>>(`${this.baseUrl}/nuevo`, body);
  }

  // ── GET / ────────────────────────────────────────────────
  /** Lista presupuestos con filtros opcionales */
  obtenerBudgets(filtros: FiltrosBudgets = {}): Observable<ApiListResponse<Budget>> {
    let params = new HttpParams();

    if (filtros.equipment_id) params = params.set('equipment_id', filtros.equipment_id);
    if (filtros.pt) params = params.set('pt', filtros.pt);
    if (filtros.obsolete != null) params = params.set('obsolete', String(filtros.obsolete));
    if (filtros.incluirCalculos != null) {
      params = params.set('incluirCalculos', String(filtros.incluirCalculos));
    }

    return this.http.get<ApiListResponse<Budget>>(`${this.baseUrl}/`, { params });
  }

  // ── GET /:id ─────────────────────────────────────────────
  /** Obtiene un presupuesto por id junto con los cálculos asociados */
  obtenerBudget(id: number): Observable<ApiItemResponse<Budget>> {
    return this.http.get<ApiItemResponse<Budget>>(`${this.baseUrl}/${id}`);
  }

  // ── PATCH /:id ───────────────────────────────────────────
  /** Actualiza campos mutables: u_comb, u_exp, dof, cof_exp, obsolete, calc_ids */
  actualizarBudget(
    id: number,
    body: ActualizarBudgetBody
  ): Observable<ApiItemResponse<Budget>> {
    return this.http.patch<ApiItemResponse<Budget>>(`${this.baseUrl}/${id}`, body);
  }

  // ── PUT /:id/obsoletar ───────────────────────────────────
  /** Marca como obsoleto (soft delete) */
  obsoletarBudget(
    id: number,
    actor: string = 'system'
  ): Observable<ApiItemResponse<Budget>> {
    return this.http.put<ApiItemResponse<Budget>>(
      `${this.baseUrl}/${id}/obsoletar`,
      { calculated_by: actor }
    );
  }

  // ── DELETE /:id/eliminar ─────────────────────────────────
  /** Elimina físicamente el presupuesto */
  eliminarBudget(id: number): Observable<ApiItemResponse<Budget>> {
    return this.http.delete<ApiItemResponse<Budget>>(`${this.baseUrl}/${id}/eliminar`);
  }
}

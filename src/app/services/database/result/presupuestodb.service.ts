// archivo: src/app/services/database/result/presupuestodb.service.ts

import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../../environment/environment';
import { AuthService } from '../../auth/auth.service';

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
  dof_inf: boolean;
  dof: number | null;
  unit: string | null;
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
  dof_inf?: boolean;
  dof: number;
  unit: string;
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
  /** El backend actual no filtra por dof_inf; se mantiene por compatibilidad
   *  pero se documenta que no tiene efecto hasta que el backend lo soporte. */
  obsolete?: boolean;
  incluirCalculos?: boolean;
}

export interface ActualizarBudgetBody {
  u_comb?: number;
  u_exp?: number;
  dof_inf?: boolean;
  dof?: number;
  unit?: string;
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

/** Errores de negocio que el backend puede devolver ───────── */

export type BudgetErrorCode =
  | 'INVALID_BUDGET'
  | 'INVALID_CAL_BUDGET'
  | 'NOT_FOUND'
  | 'FK_NOT_FOUND'
  | 'OBSOLETE_BUDGET'
  | 'OBSOLETE_UNCERTAINTY'
  | 'DUPLICATE_BUDGET'
  | 'DUPLICATE_BUDGET_SET'
  | 'DUPLICATE_UNCERTAINTY_SOURCE';

export interface BudgetConflictDetail {
  u_id: number;
  calc_id: number;
  conflicto_con: number;
}

export interface ApiErrorResponse {
  ok: false;
  code?: BudgetErrorCode | string;
  message?: string;
  detalles?: string[] | BudgetConflictDetail[];
  existingBudgetId?: number | null;
}

/** Error normalizado para manejo en componentes ───────────── */

export interface BudgetErrorNormalizado {
  status: number;
  code: string | null;
  message: string;
  detalles: Array<string | BudgetConflictDetail>;
  existingBudgetId: number | null;
  raw: unknown;
}

/**
 * Convierte un HttpErrorResponse (o cualquier error) en una estructura
 * predecible para el componente, extrayendo code / detalles / existingBudgetId
 * que el backend devuelve en el cuerpo de la respuesta.
 */
export function normalizarErrorBudget(err: unknown): BudgetErrorNormalizado {
  const httpErr = err as HttpErrorResponse | undefined;
  const status = httpErr?.status ?? 0;

  // El backend puede devolver el error en `err.error` (cuerpo) o en `err.message`
  const body = (httpErr?.error ?? {}) as Partial<ApiErrorResponse> & {
    error?: string;
    detail?: string;
  };

  const code =
    (body.code as string | undefined) ??
    (typeof (err as any)?.code === 'string' ? (err as any).code : null);

  const message =
    body.message ??
    body.error ??
    body.detail ??
    (err as any)?.message ??
    'Error desconocido al procesar el presupuesto.';

  const detallesRaw = body.detalles;
  const detalles: Array<string | BudgetConflictDetail> = Array.isArray(detallesRaw)
    ? (detallesRaw as Array<string | BudgetConflictDetail>)
    : [];

  const existingBudgetId =
    body.existingBudgetId != null ? Number(body.existingBudgetId) : null;

  return {
    status,
    code,
    message: String(message),
    detalles,
    existingBudgetId: Number.isFinite(existingBudgetId as number)
      ? existingBudgetId
      : null,
    raw: err,
  };
}

/** Servicio ──────────────────────────────────────────────── */

@Injectable({ providedIn: 'root' })
export class PresupuestodbService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);

  /**
   * Base URL del router `routes.budget.js`.
   * Ajusta según tu configuración de API (environment.apiUrl).
   */
  private readonly baseUrl = environment.apiPresupuesto;

  // ── POST /nuevo ──────────────────────────────────────────
  /** Crea el presupuesto en `budget` y sus vínculos en `cal_budget` */
  crearBudgetConCalculos(body: CrearBudgetBody): Observable<ApiItemResponse<Budget>> {
    const payload: CrearBudgetBody = {
      ...body,
      calculated_by: body.calculated_by ?? this.auth.getAuditUsername(),
    };
    return this.http.post<ApiItemResponse<Budget>>(`${this.baseUrl}/nuevo`, payload);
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
  /** Actualiza campos mutables: u_comb, u_exp, dof_inf, dof, unit, cof_exp, obsolete, calc_ids */
  actualizarBudget(
    id: number,
    body: ActualizarBudgetBody
  ): Observable<ApiItemResponse<Budget>> {
    const payload: ActualizarBudgetBody = {
      ...body,
      calculated_by: body.calculated_by ?? this.auth.getAuditUsername(),
    };
    return this.http.patch<ApiItemResponse<Budget>>(`${this.baseUrl}/${id}`, payload);
  }

  // ── PUT /:id/obsoletar ───────────────────────────────────
  /** Marca como obsoleto (soft delete) */
  obsoletarBudget(
    id: number,
    actor: string = this.auth.getAuditUsername()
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

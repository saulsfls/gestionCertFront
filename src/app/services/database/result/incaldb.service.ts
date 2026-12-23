import { Injectable, inject, signal } from '@angular/core';
import { HttpClient, HttpParams, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom, map, Observable } from 'rxjs';
import { environment } from '../../../../environment/environment';

import { AuthService } from '../../auth/auth.service';

export interface UncertaintyOutput {
  uncertainty: number;
  dof: number;
}

/** Fila tal como la devuelve el backend (`cal_data_sheet` + joins). */
export interface CalDataSheet {
  calc_id: number;
  data_sheet_id: number;
  u_id: number;
  u_clave?: string | null;
  u_name?: string | null;
  u_type?: string | null;
  /** Decimal(20,10) normalizado a number o null por el backend. */
  uncertainty: number | null;
  calculated_at: string;       // ISO timestamp (MariaDB)
  calculated_by: string | null;
  created_at: string;          // ISO timestamp
}

/** Body para crear / upsert un vínculo. */
export interface CalDataSheetInput {
  calc_id: number;
  data_sheet_id: number;
  u_id: number;
  uncertainty?: number | null;
  calculated_by?: string | null;
}

/** Respuesta estándar del backend. */
export interface ApiResponse<T> {
  ok: boolean;
  total?: number;
  data: T;
  message?: string;
  code?: string;
  detalles?: string[];
}

/** Resultado agrupado por cálculo (para guardar en bloque). */
export interface ResultadoCalculo {
  u_id: number;
  output: UncertaintyOutput;
  calc_id?: number;
}


export interface CrearCalUncertaintyInput {
  u_id: number;
  equipment_id: string;
  pt: string;
  uncertainty: number;
  dof: number;
  unit?: string | null;
  dof_inf?: boolean;
  obsolete?: boolean;
}

export interface CrearCalUncertaintyConHojasInput extends CrearCalUncertaintyInput {
  data_sheet_ids: number[];
}

export interface ActualizarCalUncertaintyInput {
  uncertainty?: number;
  dof?: number;
  unit?: string | null;
  dof_inf?: boolean;
  obsolete?: boolean;
}

export interface CalUncertainty {
  id: number;
  u_id: number;
  u_clave?: string | null;
  u_name?: string | null;
  u_type?: string | null;
  created_by: string;
  updated_by: string | null;
  equipment_id: string;
  pt: string;
  dof_inf: boolean;
  dof: number;
  uncertainty: number;
  unit: string | null;
  obsolete: boolean;
  created_at: string;
  updated_at: string;
}

@Injectable({ providedIn: 'root' })
export class IncaldbService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);

  private readonly baseUrl = environment.apiCalDataSheet;
  private readonly baseCalUnc = environment.apiIncCal;

  readonly ultimoGuardado = signal<CalDataSheet | null>(null);
  readonly ultimaIncertidumbre = signal<CalUncertainty | null>(null);
  readonly guardando = signal<boolean>(false);
  readonly ultimoError = signal<string | null>(null);

  private currentActor(): string {
    const user = this.auth.getUser();
    const id = user?.username?.trim();
    return id && id.length > 0 ? id : 'system';
  }

  // Normaliza el campo 'unit' (trim; vacío → null; máx. 10 chars)
  private normalizarUnit(value: string | null | undefined): string | null {
    if (value === null || value === undefined) return null;
    const s = String(value).trim();
    if (s === '') return null;
    return s.length > 10 ? s.slice(0, 10) : s;
  }

  async crearCalUncertainty(
    input: CrearCalUncertaintyInput
  ): Promise<CalUncertainty> {
    this.guardando.set(true);
    this.ultimoError.set(null);

    const body = {
      u_id: input.u_id,
      equipment_id: input.equipment_id,
      pt: input.pt,
      uncertainty: input.uncertainty,
      dof: input.dof,
      unit: this.normalizarUnit(input.unit),
      dof_inf: input.dof_inf ? 1 : 0,
      obsolete: input.obsolete ? 1 : 0,
      created_by: this.currentActor(),
    };

    try {
      const res = await firstValueFrom(
        this.http.post<ApiResponse<CalUncertainty>>(
          `${this.baseCalUnc}/nuevo`,
          body
        )
      );
      this.ultimaIncertidumbre.set(res.data);
      return res.data;
    } catch (err) {
      this.ultimoError.set(this.toMensaje(err));
      throw err;
    } finally {
      this.guardando.set(false);
    }
  }

  async crearCalUncertaintyConHojas(
    input: CrearCalUncertaintyConHojasInput
  ): Promise<CalUncertainty> {
    this.guardando.set(true);
    this.ultimoError.set(null);

    const data_sheet_ids = Array.from(
      new Set(
        (input.data_sheet_ids ?? [])
          .map((id) => Number(id))
          .filter((id) => Number.isFinite(id) && id > 0)
      )
    ).sort((a, b) => a - b);

    const body = {
      u_id: input.u_id,
      equipment_id: input.equipment_id,
      pt: input.pt,
      uncertainty: input.uncertainty,
      dof: input.dof,
      unit: input.unit,
      dof_inf: input.dof_inf ? 1 : 0,
      obsolete: input.obsolete ? 1 : 0,
      data_sheet_ids,
      created_by: this.currentActor(),
    };

    console.log(body);

    try {
      const res = await firstValueFrom(
        this.http.post<ApiResponse<CalUncertainty>>(
          `${this.baseCalUnc}/con-hojas`,
          body
        )
      );
      this.ultimaIncertidumbre.set(res.data);
      return res.data;
    } catch (err) {
      this.ultimoError.set(this.toMensaje(err));
      throw err;
    } finally {
      this.guardando.set(false);
    }
  }

  async listarCalUncertainty(filtros?: {
    equipment_id?: string;
    pt?: string;
    u_id?: number;
    obsolete?: boolean;
  }): Promise<CalUncertainty[]> {
    let params = new HttpParams();
    if (filtros?.equipment_id)
      params = params.set('equipment_id', filtros.equipment_id);
    if (filtros?.pt) params = params.set('pt', filtros.pt);
    if (filtros?.u_id != null) params = params.set('u_id', filtros.u_id);
    if (filtros?.obsolete != null)
      params = params.set('obsolete', String(filtros.obsolete));

    const res = await firstValueFrom(
      this.http.get<ApiResponse<CalUncertainty[]>>(this.baseCalUnc, { params })
    );
    return res.data;
  }

  async obtenerCalUncertainty(id: number): Promise<CalUncertainty | null> {
    try {
      const res = await firstValueFrom(
        this.http.get<ApiResponse<CalUncertainty>>(`${this.baseCalUnc}/${id}`)
      );
      return res.data;
    } catch (err) {
      if (err instanceof HttpErrorResponse && err.status === 404) return null;
      throw err;
    }
  }

  /**
   * Actualiza campos mutables de una incertidumbre calculada.
   * Campos permitidos por el backend: uncertainty, dof, unit, dof_inf, obsolete.
   */
  async actualizarCalUncertainty(
    id: number,
    cambios: ActualizarCalUncertaintyInput
  ): Promise<CalUncertainty> {
    this.guardando.set(true);
    this.ultimoError.set(null);

    const body: Record<string, unknown> = {
      updated_by: this.currentActor(),
    };

    if (cambios.uncertainty !== undefined) body['uncertainty'] = cambios.uncertainty;
    if (cambios.dof !== undefined)         body['dof'] = cambios.dof;
    if (cambios.unit !== undefined)        body['unit'] = this.normalizarUnit(cambios.unit);
    if (cambios.dof_inf !== undefined)     body['dof_inf'] = cambios.dof_inf ? 1 : 0;
    if (cambios.obsolete !== undefined)    body['obsolete'] = cambios.obsolete ? 1 : 0;

    try {
      const res = await firstValueFrom(
        this.http.patch<ApiResponse<CalUncertainty>>(
          `${this.baseCalUnc}/${id}`,
          body
        )
      );
      this.ultimaIncertidumbre.set(res.data);
      return res.data;
    } catch (err) {
      this.ultimoError.set(this.toMensaje(err));
      throw err;
    } finally {
      this.guardando.set(false);
    }
  }

  async obsoletarCalUncertainty(id: number): Promise<CalUncertainty> {
    this.guardando.set(true);
    this.ultimoError.set(null);

    const body = {
      obsolete: 1,
      updated_by: this.currentActor(),
    };

    try {
      const res = await firstValueFrom(
        this.http.patch<ApiResponse<CalUncertainty>>(
          `${this.baseCalUnc}/${id}`,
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

  async eliminarCalUncertainty(id: number): Promise<CalUncertainty | null> {
    try {
      const res = await firstValueFrom(
        this.http.delete<ApiResponse<CalUncertainty>>(
          `${this.baseCalUnc}/${id}/eliminar`
        )
      );
      return res.data;
    } catch (err) {
      if (err instanceof HttpErrorResponse && err.status === 404) return null;
      throw err;
    }
  }

  async guardarResultado(
    calcId: number,
    dataSheetId: number,
    uId: number,
    _output?: UncertaintyOutput
  ): Promise<CalDataSheet> {
    this.guardando.set(true);
    this.ultimoError.set(null);

    const body: CalDataSheetInput = {
      calc_id: calcId,
      data_sheet_id: dataSheetId,
      u_id: uId,
      calculated_by: this.currentActor(),
    };

    try {
      const res = await firstValueFrom(
        this.http.post<ApiResponse<CalDataSheet>>(`${this.baseUrl}/guardar`, body)
      );
      this.ultimoGuardado.set(res.data);
      return res.data;
    } catch (err) {
      this.ultimoError.set(this.toMensaje(err));
      throw err;
    } finally {
      this.guardando.set(false);
    }
  }

  async guardarResultados(
    calcId: number,
    dataSheetId: number,
    resultados: Array<{
      u_id: number;
      output?: UncertaintyOutput;
    }>
  ): Promise<CalDataSheet[]> {
    this.guardando.set(true);
    this.ultimoError.set(null);

    try {
      const guardados: CalDataSheet[] = [];
      for (const r of resultados) {
        const vinculo = await this.guardarResultado(
          calcId,
          dataSheetId,
          r.u_id
        );
        guardados.push(vinculo);
      }
      return guardados;
    } catch (err) {
      this.ultimoError.set(this.toMensaje(err));
      throw err;
    } finally {
      this.guardando.set(false);
    }
  }

  async actualizarResultado(
    calcId: number,
    dataSheetId: number,
    uId: number
  ): Promise<CalDataSheet> {
    this.guardando.set(true);
    this.ultimoError.set(null);

    const body: Partial<CalDataSheetInput> = {
      calculated_by: this.currentActor(),
    };

    try {
      const res = await firstValueFrom(
        this.http.patch<ApiResponse<CalDataSheet>>(
          `${this.baseUrl}/${calcId}/${dataSheetId}/${uId}`,
          body
        )
      );
      this.ultimoGuardado.set(res.data);
      return res.data;
    } catch (err) {
      this.ultimoError.set(this.toMensaje(err));
      throw err;
    } finally {
      this.guardando.set(false);
    }
  }

  async listar(filtros?: {
    calc_id?: number;
    data_sheet_id?: number;
    u_id?: number;
  }): Promise<CalDataSheet[]> {
    let params = new HttpParams();
    if (filtros?.calc_id != null) params = params.set('calc_id', filtros.calc_id);
    if (filtros?.data_sheet_id != null)
      params = params.set('data_sheet_id', filtros.data_sheet_id);
    if (filtros?.u_id != null) params = params.set('u_id', filtros.u_id);

    const res = await firstValueFrom(
      this.http.get<ApiResponse<CalDataSheet[]>>(this.baseUrl, { params })
    );
    return res.data;
  }

  async listarPorCalc(calcId: number): Promise<CalDataSheet[]> {
    const res = await firstValueFrom(
      this.http.get<ApiResponse<CalDataSheet[]>>(`${this.baseUrl}/calc/${calcId}`)
    );
    return res.data;
  }

  async listarPorHoja(dataSheetId: number): Promise<CalDataSheet[]> {
    const res = await firstValueFrom(
      this.http.get<ApiResponse<CalDataSheet[]>>(`${this.baseUrl}/hoja/${dataSheetId}`)
    );
    return res.data;
  }

  async obtener(
    calcId: number,
    dataSheetId: number,
    uId: number
  ): Promise<CalDataSheet | null> {
    try {
      const res = await firstValueFrom(
        this.http.get<ApiResponse<CalDataSheet>>(
          `${this.baseUrl}/${calcId}/${dataSheetId}/${uId}`
        )
      );
      return res.data;
    } catch (err) {
      if (err instanceof HttpErrorResponse && err.status === 404) return null;
      throw err;
    }
  }

  async eliminar(
    calcId: number,
    dataSheetId: number,
    uId: number
  ): Promise<CalDataSheet | null> {
    try {
      const res = await firstValueFrom(
        this.http.delete<ApiResponse<CalDataSheet>>(
          `${this.baseUrl}/${calcId}/${dataSheetId}/${uId}/eliminar`
        )
      );
      return res.data;
    } catch (err) {
      if (err instanceof HttpErrorResponse && err.status === 404) return null;
      throw err;
    }
  }

  private toMensaje(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
      const body = err.error as Partial<ApiResponse<unknown>> | null;
      return body?.message ?? `Error HTTP ${err.status}`;
    }
    return err instanceof Error ? err.message : 'Error desconocido';
  }

  // En IncaldbService
  listarPorEquipoPt(equipment_id: string, pt: string): Observable<CalUncertainty[]> {
    return this.http.get<{ ok: boolean; data: CalUncertainty[] }>(
      `${this.baseUrl}/`,
      { params: new HttpParams().set('equipment_id', equipment_id).set('pt', pt) }
    ).pipe(map(r => r.data ?? []));
  }

}

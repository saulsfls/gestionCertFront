// src/app/models/cal-data-sheet.model.ts

/** Tipos de incertidumbre calculables (coinciden con las claves de "tipo"). */
export type TipoIncertidumbre =
  | 'deriva'
  | 'repetibilidad'
  | 'reproducibilidad'
  | 'estabilidad'
  | 'referencia'
  | 'sesgo';

/** Salida universal de todos los cálculos de incertidumbre. */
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
  /** Identificador de la incertidumbre (u_id de cal_uncertainty). */
  u_id: number;
  /** Salida del cálculo (uncertainty + dof). */
  output: UncertaintyOutput;
  /** Tipo de cálculo (informativo; el backend no lo persiste en cal_data_sheet). */
  tipo: TipoIncertidumbre;
  /** Si ya se guardó antes, este es su calc_id. */
  calc_id?: number;
}

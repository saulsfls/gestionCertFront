/** Salida universal para todos los cálculos de incertidumbre */
export interface UncertaintyOutput {
  uncertainty: number;
  dof: number;
}

export interface ResolucionInput {
  minSignifDigit: number;
}

// --- Entradas y Salidas de Deriva ---
export interface DerivaInput {
  errores: number[];
  tiempoIntermedio: number[];
  intervaloCalibracion: number;
}
export type DerivaOutput = UncertaintyOutput;

// --- Entradas y Salidas de Repetibilidad ---
export interface RepetibilidadInput {
  /** Errores ya calculados por operador (una fila/columna por operador) */
  erroresPorOperador: number[][];
}

export interface ReproducibilidadInput {
  erroresPorOperador: number[][];
}

export type ReproducibilidadOutput = UncertaintyOutput;

// --- Entradas y Salidas de Estabilidad ---
export interface EstabilidadInput {
  errores: number[];
}
export type EstabilidadOutput = UncertaintyOutput;

// --- Entradas y Salidas de Referencia / Patrón ---
export interface ReferenciaInput {
  /** Incertidumbres de certificados, del más antiguo al más reciente. */
  incertidumbres: number[];
}
export type ReferenciaOutput = UncertaintyOutput;

// --- Entradas y Salidas de Sesgo ---
export interface SesgoInput {
  medidas: number[];
  referencia: number[];    // requerido si porcentaje=false
  porcentaje: boolean;     // default false
}
export type SesgoOutput = UncertaintyOutput;

export interface IncertidumbreComponente {
  uncertainty: number;
  dof: number;
  dof_inf: boolean | number; // 1 / true => DOF_INF (1e100)
  unit?: string | null;
  pt?: string;
}

export interface CombinadaInput {
  componentes: IncertidumbreComponente[];
}

export interface CombinadaOutput {
  uncertaintyCombinada: number;
  dofEfectivos: number;
  coefExpansion: number;
  uncertaintyExpandida: number;
  uncertaintyExpandidaK2: number;
}

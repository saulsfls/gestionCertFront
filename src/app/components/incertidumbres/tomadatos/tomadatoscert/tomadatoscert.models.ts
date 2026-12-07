export interface DataTableColumn {
  key: string;
  label: string;
  unit?: string | null;
  /** CC del certificado del que se tomaron los datos (ej. "TEST1") */
  certificate?: string;
  /** Id de la tabla de la cual se toman los datos */
  table_id?: string;
  /** Fecha de calibración del certificado (ISO o YYYY-MM-DD) */
  date_cal?: string | null;
}

export interface DataTableRow {
  [columnKey: string]: any;
}

export interface DataTable {
  clave_u: string[];
  unit: string;
  range_value: string;
  /** Comentarios */
  comments: string;
  u_imported: number | null;
  columns: DataTableColumn[];
  rows: DataTableRow[];
}

export interface TablaSeleccionHoja {
  tablaIndex: number;
  seleccionada: boolean;
  columnaErrorKey: string;
  columnaIncertidumbreKey: string;
  columnaReferenciaKey: string;
  filaIndex: number;
}

export interface HojaDatosConfig {
  id: number;
  rango: string | null;
  selecciones: Record<number, TablaSeleccionHoja>;
  hoja: DataTable | null;
  hojaTexto: string;
}

// src/app/models/data-sheet.models.ts

/** Columna dentro de una tabla del data sheet */
export interface DataTableColumn {
  key: string;
  label: string;
  unit?: string; // opcional; "NA" = sin unidad
}

/** Fila: mapa key_columna → valor */
export type DataTableRow = Record<string, string | number | null>;

/** Tabla del data sheet */
export interface DataTable {
  clave_u: string;          // fijo: "U5, U6"
  unit: string;             // unidad universal de la tabla
  ref_value: number;        // valor de referencia
  comments: string;
  columns: DataTableColumn[];
  rows: DataTableRow[];
}

/** Estructura completa del data sheet */
export interface DataSheet {
  'Data Table': DataTable[];
}

/** Payload del formulario */
export interface TomaDatosPayload {
  equipment_id: string;
  pt: string;
  data_sheet: DataSheet;
}

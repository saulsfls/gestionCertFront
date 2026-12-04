import { Component, OnInit, ChangeDetectorRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { AlertService } from '../../../services/core/alert.service';
import { HojadatosService } from '../../../services/database/home/hojadatos.service';
import { DataSheet } from '../../../models/hojadatos.models';
import { Workbook } from 'exceljs';
import { finalize } from 'rxjs/operators';

// Interfaz para manejar las tablas internas del JSON (Data Table)
interface DataTableRaw {
  clave_u?: string;
  unit?: string;
  ref_value?: number;
  comments?: string;
  columns?: Array<{ key: string; label?: string; unit?: string }>;
  rows?: Array<Record<string, string | number | null>>;
}

@Component({
  selector: 'app-viewhojadatos',
  standalone: true,
  imports: [FormsModule, CommonModule],
  templateUrl: './viewhojadatos.html',
  styleUrl: './viewhojadatos.css',
})
export class Viewhojadatos implements OnInit {
  private readonly alert = inject(AlertService);
  private readonly hojasService = inject(HojadatosService);

  hoja: DataSheet | null = null;
  tablas: DataTableRaw[] = [];
  filteredTables: DataTableRaw[] = [];

  loading = false;
  errorMsg: string | null = null;

  searchTerm = '';
  collapsedTables: { [index: number]: boolean } = {};

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id');
    if (id) {
      this.loadDetail(id);
    } else {
      this.errorMsg = 'No se proporcionó un ID de hoja de datos.';
      this.alert.error('No se proporcionó un ID de hoja de datos.', 'Error de navegación');
    }
  }

  loadDetail(id: string | number): void {
    this.loading = true;
    this.errorMsg = null;
    this.hoja = null;
    this.tablas = [];
    this.filteredTables = [];
    this.searchTerm = '';
    this.collapsedTables = {};

    this.hojasService
      .obtenerPorId(Number(id))
      .pipe(
        finalize(() => {
          this.loading = false;
          this.cdr.detectChanges();
        })
      )
      .subscribe({
        next: (res: DataSheet) => {
          if (!res) {
            this.errorMsg = 'No se recibieron datos de la hoja.';
            return;
          }
          this.hoja = res;

          // Parsear el JSON de data
          const parsedData = this.hojasService.parseData<any>(res);
          const rawTables = parsedData?.['Data Table'] || [];

          if (Array.isArray(rawTables)) {
            this.tablas = rawTables;
          } else {
            this.tablas = [];
          }

          this.applyFilter();
        },
        error: (err) => {
          this.errorMsg = err.error?.message || 'Error al cargar la hoja de datos.';
          this.alert.error(this.errorMsg ?? 'Error al cargar la hoja.', 'Error');
        }
      });
  }


  // BÚSQUEDA DE TABLAS

  applyFilter(): void {
    const term = this.searchTerm.trim().toLowerCase();

    if (!term) {
      this.filteredTables = [...this.tablas];
      return;
    }

    this.filteredTables = this.tablas.filter(t => {
      const haystack = [
        t.clave_u,
        t.unit,
        t.ref_value?.toString(),
        t.comments
      ].filter(Boolean).join(' ').toLowerCase();

      const cols = (t.columns || [])
        .map(c => `${c.label || ''} ${c.key || ''} ${c.unit || ''}`)
        .join(' ').toLowerCase();

      const rowsText = (t.rows || [])
        .map(r => Object.values(r).join(' '))
        .join(' ').toLowerCase();

      return haystack.includes(term) || cols.includes(term) || rowsText.includes(term);
    });
  }

  clearSearch(): void {
    this.searchTerm = '';
    this.applyFilter();
  }


  // COLAPSAR / EXPANDIR TABLAS

  private realIndex(table: DataTableRaw): number {
    return this.tablas.indexOf(table);
  }

  isCollapsed(table: DataTableRaw): boolean {
    const idx = this.realIndex(table);
    return idx >= 0 ? !!this.collapsedTables[idx] : false;
  }

  toggleCollapse(table: DataTableRaw, event?: Event): void {
    if (event) event.stopPropagation();
    const idx = this.realIndex(table);
    if (idx < 0) return;
    this.collapsedTables[idx] = !this.collapsedTables[idx];
  }

  expandAll(): void {
    this.filteredTables.forEach(t => {
      const idx = this.realIndex(t);
      if (idx >= 0) this.collapsedTables[idx] = false;
    });
  }

  collapseAll(): void {
    this.filteredTables.forEach(t => {
      const idx = this.realIndex(t);
      if (idx >= 0) this.collapsedTables[idx] = true;
    });
  }

  get hasCollapsed(): boolean {
    return this.filteredTables.some(t => this.isCollapsed(t));
  }

  get hasExpanded(): boolean {
    return this.filteredTables.some(t => !this.isCollapsed(t));
  }


  // COPIAR TABLA AL PORTAPAPELES (TSV)

  async copyTable(table: DataTableRaw, event?: Event): Promise<void> {
    if (event) event.stopPropagation();

    try {
      const headers = (table.columns || []).map(col => {
        const label = col.label || col.key || '';
        const unit = col.unit ? ` (${col.unit})` : '';
        return `${label}${unit}`;
      });

      const lines: string[] = [];
      if (table.comments) lines.push(`Comentarios: ${table.comments}`);
      if (lines.length > 0) lines.push('');

      lines.push(headers.join('\t'));

      (table.rows || []).forEach(row => {
        const rowData = (table.columns || []).map(col => {
          const val = row[col.key];
          return val !== undefined && val !== null ? String(val) : '';
        });
        lines.push(rowData.join('\t'));
      });

      await this.writeToClipboard(lines.join('\n'));
      this.alert.success('Tabla copiada. Lista para pegar en Excel.', 'Copiado');
    } catch (err) {
      console.error('Error al copiar:', err);
      this.alert.error('No se pudo copiar la tabla.', 'Error');
    }
  }

  private async writeToClipboard(text: string): Promise<void> {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand('copy');
    document.body.removeChild(textarea);
  }


  // EXPORTAR A EXCEL

  async exportToExcel(): Promise<void> {
    if (!this.hoja) return;

    try {
      const workbook = new Workbook();
      const worksheet = workbook.addWorksheet('Hoja de Datos');
      const sheetData: any[][] = [];

      // Resumen
      sheetData.push(['RESUMEN DE LA HOJA DE DATOS']);
      sheetData.push([]);
      sheetData.push(['ID', this.hoja.id]);
      sheetData.push(['Equipment ID', this.hoja.equipment_id]);
      sheetData.push(['PT', this.hoja.pt]);
      sheetData.push(['Creado Por', (this.hoja as any).created_by || 'N/A']);
      sheetData.push(['Fecha Creación', (this.hoja as any).created_at || 'N/A']);
      sheetData.push([]);
      sheetData.push([]);

      // Tablas
      if (this.tablas.length > 0) {
        sheetData.push(['TABLAS DEL DATA SHEET']);
        sheetData.push([]);

        this.tablas.forEach((table, idx) => {
          sheetData.push([`Tabla #${idx + 1}: ${table.clave_u || 'Sin clave'}`]);
          sheetData.push(['Ref. Value', table.ref_value ?? 'N/A', 'Unidad', table.unit ?? 'N/A']);
          if (table.comments) sheetData.push(['Comentarios', table.comments]);
          sheetData.push([]);

          const headers = (table.columns || []).map(c => c.label || c.key);
          sheetData.push(headers);

          (table.rows || []).forEach(row => {
            const rowData = (table.columns || []).map(c => row[c.key] ?? '');
            sheetData.push(rowData);
          });
          sheetData.push([]);
        });
      }

      sheetData.forEach(row => worksheet.addRow(row));

      // Auto-ajustar columnas
      worksheet.columns.forEach(col => {
        let maxLen = 12;
        col.eachCell?.({ includeEmpty: true }, cell => {
          const len = cell.value ? String(cell.value).length : 0;
          if (len > maxLen) maxLen = Math.min(len, 50);
        });
        col.width = maxLen + 2;
      });

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });

      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `HojaDatos_${this.hoja.equipment_id || this.hoja.id}.xlsx`;
      link.click();
      URL.revokeObjectURL(link.href);

      this.alert.success('Excel generado correctamente.', 'Exportación exitosa');
    } catch (err) {
      console.error('Error al exportar:', err);
      this.alert.error('No se pudo generar el archivo Excel.', 'Error');
    }
  }

  volver(): void {
    this.router.navigate(['/list-cal-inc']); // Ajusta la ruta según tu app
  }

  editarHoja(): void {
    if (!this.hoja?.id) {
      this.alert.error("La hoja no existe", "Error");
      return;
    }
    this.router.navigate(['/edit-hoja-datos', this.hoja.id]); // Ajusta la ruta según tu app
  }
}

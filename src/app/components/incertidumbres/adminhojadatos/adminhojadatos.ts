import {
  ChangeDetectorRef,
  Component,
  OnInit,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

import { AuthService } from '../../../services/auth/auth.service';
import { AlertService } from '../../../services/core/alert.service';
import { HojadatosService } from '../../../services/database/home/hojadatos.service';
import {
  DataSheet,
  VinculoCalDataSheet,
  ResultadoModular,
  VincularPayload,
} from '../../../models/hojadatos.models';

type CellValue = string | number | null;
type DataRow = Record<string, CellValue>;

interface DataTableRaw {
  clave_u?: string;
  unit?: string;
  ref_value?: number;
  comments?: string;
  columns?: Array<{ key: string; label?: string; unit?: string }>;
  rows?: DataRow[];
}

interface EditState {
  tablas: DataTableRaw[];
  foco: { ti: number; ri: number; key: string } | null;
}

@Component({
  selector: 'app-adminhojadatos',
  standalone: true,
  imports: [FormsModule, CommonModule],
  templateUrl: './adminhojadatos.html',
  styleUrl: './adminhojadatos.css',
})
export class Adminhojadatos implements OnInit {
  private readonly alert = inject(AlertService);
  private readonly auth = inject(AuthService);
  private readonly hojaService = inject(HojadatosService);

  // ── Estado principal ──
  listaHojas: DataSheet[] = [];
  cargando = false;

  // ── Filtros Avanzados ──
  textoBusqueda = '';
  filtroEquipo = '';
  filtroPt = '';
  filtroCreadoPor = '';
  fechaDesde = '';
  fechaHasta = '';

  // ── Opciones dinámicas de filtros ──
  equiposUnicos: string[] = [];
  ptsUnicos: string[] = [];
  usuariosUnicos: string[] = [];

  // ── Paginación ──
  pagina = 1;
  tamanoPagina = 25;

  generandoReporte = false;
  idExpandido: number | null = null;
  private tablasInternasExpandidas = new Set<string>();
  private eliminando = new Set<number>();

  vinculosPorHoja = new Map<number, VinculoCalDataSheet[]>();
  resultadosPorHoja = new Map<number, ResultadoModular[]>();
  presupuestoPorHoja = new Map<number, ResultadoModular[]>();
  cargandoVinculos = new Set<number>();
  cargandoResultados = new Set<number>();

  editStates = new Map<number, EditState>();
  guardando = new Set<number>();

  // Diccionario opcional para traducir claves de incertidumbre a nombres
  private readonly catalogoU: Record<string, string> = {
    'U1': 'Calibración del Patrón',
    'U2': 'Resolución del Equipo',
    'U3': 'Deriva del Patrón',
    'U4': 'Error de Cero',
    'U5': 'Repetibilidad',
    'U6': 'Reproducibilidad',
  };

  constructor(
    private cdr: ChangeDetectorRef,
    private router: Router
  ) {}

  ngOnInit(): void {
    this.verificarPassword();
  }

  // ── Autenticación ──
  async verificarPassword(): Promise<void> {
    if (this.auth.isSessionUnlocked()) {
      this.obtenerHojas();
      return;
    }
    const pass = await this.alert.prompt(
      'Ingrese la contraseña para acceder a la administración de hojas de datos.',
      'Acceso restringido',
      {
        type: 'question',
        confirmText: 'Acceder',
        cancelText: 'Cancelar',
        dismissible: false,
        prompt: { placeholder: 'Contraseña…', defaultValue: '', inputType: 'password' },
      }
    );
    if (pass === null) {
      this.alert.info('Acceso cancelado.', 'Saliendo');
      this.router.navigate(['/list-hoja-datos']);
      return;
    }
    if (!pass || !this.auth.loginWithPassword(pass)) {
      this.alert.error('Contraseña incorrecta. Acceso denegado.', 'Acceso denegado');
      this.router.navigate(['/list-hoja-datos']);
      return;
    }
    this.alert.success('Acceso concedido.', 'Bienvenido');
    this.obtenerHojas();
  }

  // ── Carga ──
  obtenerHojas(): void {
    this.cargando = true;
    this.cdr.detectChanges();

    this.hojaService.listar().subscribe({
      next: (lista: DataSheet[]) => {
        this.listaHojas = lista ?? [];
        this.recalcularFiltros();
        this.cargando = false;
        this.cdr.detectChanges();
        this.alert.success(
          `Se cargaron ${this.listaHojas.length} hojas de datos.`,
          'Lista actualizada'
        );
      },
      error: (err: any) => {
        console.error('Error al obtener hojas:', err);
        this.cargando = false;
        this.cdr.detectChanges();
        this.alert.error(
          err?.error?.message || 'Error al conectar con la base de datos.',
          'Error'
        );
      },
    });
  }

  private recalcularFiltros(): void {
    const equipos = new Set<string>();
    const pts = new Set<string>();
    const usuarios = new Set<string>();

    for (const h of this.listaHojas) {
      if (h.equipment_id) equipos.add(String(h.equipment_id));
      if (h.pt) pts.add(String(h.pt));
      if (h.created_by) usuarios.add(String(h.created_by));
    }

    this.equiposUnicos = Array.from(equipos).sort((a, b) => a.localeCompare(b, 'es'));
    this.ptsUnicos = Array.from(pts).sort((a, b) => a.localeCompare(b, 'es'));
    this.usuariosUnicos = Array.from(usuarios).sort((a, b) => a.localeCompare(b, 'es'));
  }

  // ── Filtros y Paginación ──
  get hojasFiltradas(): DataSheet[] {
    const desde = this.fechaDesde ? new Date(this.fechaDesde + 'T00:00:00').getTime() : null;
    const hasta = this.fechaHasta ? new Date(this.fechaHasta + 'T23:59:59').getTime() : null;

    return this.listaHojas.filter((h) => {
      // Selects
      if (this.filtroEquipo && h.equipment_id !== this.filtroEquipo) return false;
      if (this.filtroPt && h.pt !== this.filtroPt) return false;
      if (this.filtroCreadoPor && h.created_by !== this.filtroCreadoPor) return false;

      // Fechas
      if (desde || hasta) {
        const fechaCreacion = h.created_at ? new Date(h.created_at).getTime() : null;
        if (!fechaCreacion) return false;
        if (desde && fechaCreacion < desde) return false;
        if (hasta && fechaCreacion > hasta) return false;
      }

      // Texto
      if (!this.textoBusqueda.trim()) return true;
      const q = this.textoBusqueda.toLowerCase().trim();
      return (
        String(h.id ?? '').toLowerCase().includes(q) ||
        String(h.equipment_id ?? '').toLowerCase().includes(q) ||
        String(h.pt ?? '').toLowerCase().includes(q) ||
        String(h.created_by ?? '').toLowerCase().includes(q)
      );
    });
  }

  get totalPaginas(): number {
    return Math.max(1, Math.ceil(this.hojasFiltradas.length / this.tamanoPagina));
  }

  get hojasPaginadas(): DataSheet[] {
    const inicio = (this.pagina - 1) * this.tamanoPagina;
    return this.hojasFiltradas.slice(inicio, inicio + this.tamanoPagina);
  }

  get resumenFiltros(): string {
    const partes: string[] = [];
    if (this.filtroEquipo) partes.push(`Equipo: ${this.filtroEquipo}`);
    if (this.filtroPt) partes.push(`PT: ${this.filtroPt}`);
    if (this.filtroCreadoPor) partes.push(`Autor: ${this.filtroCreadoPor}`);
    if (this.fechaDesde || this.fechaHasta) {
      partes.push(`Fecha: ${this.fechaDesde || '…'} a ${this.fechaHasta || '…'}`);
    }
    if (this.textoBusqueda.trim()) partes.push(`"${this.textoBusqueda.trim()}"`);
    return partes.join(' · ');
  }

  limpiarFiltros(): void {
    this.textoBusqueda = '';
    this.filtroEquipo = '';
    this.filtroPt = '';
    this.filtroCreadoPor = '';
    this.fechaDesde = '';
    this.fechaHasta = '';
    this.pagina = 1;
    this.cdr.detectChanges();
  }

  onFiltroChange(): void {
    this.pagina = 1;
    this.cdr.detectChanges();
  }

  irPagina(p: number): void {
    if (p < 1 || p > this.totalPaginas) return;
    this.pagina = p;
    this.cdr.detectChanges();
  }

  anterior(): void {
    this.irPagina(this.pagina - 1);
  }

  siguiente(): void {
    this.irPagina(this.pagina + 1);
  }

  // ── Helpers del data sheet ──
  tablasDe(h: DataSheet): DataTableRaw[] {
    const data = this.hojaService.parseData<any>(h);
    const tables = data?.['Data Table'];
    return Array.isArray(tables) ? tables : [];
  }

  // ═══════════════════════════════════════════════════════════════════
  // NUEVO: PARSEO ESTÉTICO DE CLAVE_U
  // ═══════════════════════════════════════════════════════════════════
  formatoClaveU(clave: unknown): string {
  // 1) Vacíos / nulos
  if (clave === null || clave === undefined || clave === '') {
    return 'Tabla sin título';
  }

  // 2) Strings (posible JSON serializado o texto plano)
  if (typeof clave === 'string') {
    const s = clave.trim();
    if (!s) return 'Tabla sin título';

    // Si es JSON serializado → parsear y recursar
    if (
      (s.startsWith('[') && s.endsWith(']')) ||
      (s.startsWith('{') && s.endsWith('}'))
    ) {
      try {
        return this.formatoClaveU(JSON.parse(s));
      } catch {
        return s;
      }
    }
    return s;
  }

  // 3) Arrays → unir elementos parseados
  if (Array.isArray(clave)) {
    if (clave.length === 0) return 'Tabla sin título';
    const partes = clave
      .map((v) => this.formatoClaveU(v))
      .filter((v) => !!v && v !== 'Tabla sin título');
    return partes.length ? partes.join(' · ') : 'Tabla sin título';
  }

  // 4) Objetos → buscar campos comunes
  if (typeof clave === 'object') {
    const obj = clave as Record<string, unknown>;
    const preferidos = [
      'label', 'nombre', 'name', 'title', 'titulo',
      'simbolo', 'symbol', 'clave', 'key',
    ];
    for (const k of preferidos) {
      const v = obj[k];
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
    for (const v of Object.values(obj)) {
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
    try {
      return JSON.stringify(obj);
    } catch {
      return 'Tabla sin título';
    }
  }

  // 5) Números / booleanos
  return String(clave);
}

  propiedadesTabla(t: DataTableRaw): Array<{ key: string; value: string }> {
    const omitir = new Set(['columns', 'rows']);
    const out: Array<{ key: string; value: string }> = [];
    for (const [k, v] of Object.entries(t as Record<string, unknown>)) {
      if (omitir.has(k)) continue;
      if (v === null || v === undefined) continue;
      const value = typeof v === 'object' ? JSON.stringify(v) : String(v);
      if (value === '') continue;
      out.push({ key: k, value });
    }
    return out;
  }

  columnasDe(t: DataTableRaw): Array<{ key: string; label: string; unit?: string }> {
    return (t.columns ?? []).map((c) => ({
      key: c.key,
      label: c.label ?? c.key,
      unit: c.unit,
    }));
  }

  valorDe(row: DataRow, key: string): string {
    const v = row?.[key];
    if (v === null || v === undefined) return '';
    return typeof v === 'object' ? JSON.stringify(v) : String(v);
  }

  // ── Edición inline ──
  estaEditando(h: DataSheet): boolean {
    return h.id != null && this.editStates.has(h.id);
  }

  tablasVisibles(h: DataSheet): DataTableRaw[] {
    const state = h.id != null ? this.editStates.get(h.id) : undefined;
    return state ? state.tablas : this.tablasDe(h);
  }

  iniciarEdicion(h: DataSheet): void {
    if (h.id == null) return;
    const tablas = JSON.parse(JSON.stringify(this.tablasDe(h))) as DataTableRaw[];
    this.editStates.set(h.id, { tablas, foco: null });
    this.cdr.detectChanges();
  }

  cancelarEdicion(h: DataSheet): void {
    if (h.id == null) return;
    this.editStates.delete(h.id);
    this.cdr.detectChanges();
  }

  onCellChange(h: DataSheet, ti: number, ri: number, key: string, value: any): void {
    if (h.id == null) return;
    const state = this.editStates.get(h.id);
    if (!state) return;
    const tabla = state.tablas[ti];
    const fila = tabla?.rows?.[ri];
    if (!fila) return;
    fila[key] = value === '' ? null : value;
    state.foco = { ti, ri, key };
    this.cdr.detectChanges();
  }

  guardarEdicion(h: DataSheet): void {
    if (h.id == null) return;
    const state = this.editStates.get(h.id);
    if (!state) return;

    const dataSheet = { 'Data Table': state.tablas };
    this.guardando.add(h.id);
    this.cdr.detectChanges();

    this.hojaService.actualizar(h.id, { data: dataSheet } as any).subscribe({
      next: (hojaActualizada: DataSheet) => {
        this.listaHojas = this.listaHojas.map((x) =>
          x.id === h.id ? { ...x, ...hojaActualizada } : x
        );
        this.editStates.delete(h.id!);
        this.guardando.delete(h.id!);
        this.cdr.detectChanges();
        this.alert.success('Cambios guardados correctamente.', 'Guardado');
      },
      error: (err) => {
        this.guardando.delete(h.id!);
        this.cdr.detectChanges();
        this.alert.error(
          err?.error?.message || 'No se pudieron guardar los cambios.',
          'Error al guardar'
        );
      },
    });
  }

  // ── Getters tipados para el template ──
  createdAtDe(h: DataSheet): string | null {
    return (h as any)?.created_at ?? null;
  }
  createdByDe(h: DataSheet): string {
    return (h as any)?.created_by ?? '—';
  }
  updatedAtDe(h: DataSheet): string | null {
    return (h as any)?.updated_at ?? null;
  }
  updatedByDe(h: DataSheet): string {
    return (h as any)?.updated_by ?? '—';
  }

  calibracionIdDe(v: VinculoCalDataSheet): string | number {
    return (v as any)?.calc_id ?? '—';
  }

  commentsDeVinculo(v: VinculoCalDataSheet): string {
    const uName = (v as any)?.u_name;
    const uClave = (v as any)?.u_clave;
    if (uName && uClave) return `${uName} (${uClave})`;
    if (uName) return uName;
    return `Hoja #${(v as any)?.data_sheet_id ?? '?'}`;
  }

  labelDeResultado(r: ResultadoModular): string {
    return (r as any)?.u_clave ?? (r as any)?.clave ?? (r as any)?.label ?? (r as any)?.key ?? 'Incertidumbre';
  }

  valorDeResultado(r: ResultadoModular): string | number {
    return (r as any)?.uncertainty ?? (r as any)?.value ?? (r as any)?.resultado ?? '—';
  }

  uncertaintyDeVinculo(v: VinculoCalDataSheet): number | null {
    const u = (v as any)?.uncertainty;
    return u != null ? Number(u) : null;
  }

  formatFechaCompleta(value?: string | null): string {
    if (!value) return '—';
    const d = new Date(value);
    if (isNaN(d.getTime())) return String(value);
    return d.toLocaleString('es-MX', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
  }

  formatFechaCorta(value?: string | null): string {
    if (!value) return '—';
    const d = new Date(value);
    if (isNaN(d.getTime())) return String(value);
    return d.toLocaleString('es-MX', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit',
    });
  }

  diasDesde(value?: string | null): number {
    if (!value) return 0;
    const t = new Date(value).getTime();
    if (isNaN(t)) return 0;
    return Math.max(0, Math.floor((Date.now() - t) / 86400000));
  }

  trackByHojaId(_: number, h: DataSheet): number {
    return Number(h.id);
  }

  toggleTablaInterna(hojaId: number | undefined, tablaIndex: number): void {
    if (hojaId == null) return;
    const key = `${hojaId}-${tablaIndex}`;
    if (this.tablasInternasExpandidas.has(key)) {
      this.tablasInternasExpandidas.delete(key);
    } else {
      this.tablasInternasExpandidas.add(key);
    }
    this.cdr.detectChanges();
  }

  estaTablaExpandida(hojaId: number, tablaIndex: number): boolean {
    return this.tablasInternasExpandidas.has(`${hojaId}-${tablaIndex}`);
  }

  toggleDetalle(id: number | undefined): void {
    if (id == null) return;
    if (this.idExpandido === id) {
      this.idExpandido = null;
      return;
    }
    this.editStates.clear();
    this.idExpandido = id;
    this.cargarVinculos(id);
    this.cargarUltimosResultados(id);
  }

  private cargarVinculos(id: number): void {
    if (this.vinculosPorHoja.has(id) || this.cargandoVinculos.has(id)) return;
    this.cargandoVinculos.add(id);
    this.cdr.detectChanges();
    this.hojaService.vinculosPorHoja(id).subscribe({
      next: (v) => {
        this.vinculosPorHoja.set(id, v ?? []);
        this.cargandoVinculos.delete(id);
        this.cdr.detectChanges();
      },
      error: () => {
        this.vinculosPorHoja.set(id, []);
        this.cargandoVinculos.delete(id);
        this.cdr.detectChanges();
      },
    });
  }

  private cargarUltimosResultados(id: number): void {
    if (this.resultadosPorHoja.has(id) || this.cargandoResultados.has(id)) return;
    this.cargandoResultados.add(id);
    this.cdr.detectChanges();
    this.hojaService.ultimosResultadosPorHoja(id).subscribe({
      next: (r) => {
        this.resultadosPorHoja.set(id, r ?? []);
        this.cargandoResultados.delete(id);
        this.cdr.detectChanges();
      },
      error: () => {
        this.resultadosPorHoja.set(id, []);
        this.cargandoResultados.delete(id);
        this.cdr.detectChanges();
      },
    });
  }

  // ── Acciones CRUD ──
  editarHoja(h: DataSheet): void {
    this.idExpandido = null;
    this.router.navigate(['/toma-datos-exp-edit', h.id]);
  }

  async eliminarHoja(id: number | undefined): Promise<void> {
    if (id == null) return;
    this.idExpandido = null;
    if (this.eliminando.has(id)) return;

    const hoja = this.listaHojas.find((x) => x.id === id);
    const identificador = hoja
      ? `Equipo ${hoja.equipment_id ?? '?'} / PT ${hoja.pt ?? '?'}`
      : `ID ${id}`;

    const ok = await this.alert.confirm(
      `Se eliminará permanentemente la hoja "${identificador}". Esta acción no se puede deshacer.`,
      'Eliminar hoja de datos',
      { type: 'error', confirmText: 'Sí, eliminar', cancelText: 'Cancelar', dismissible: false }
    );
    if (!ok) return;

    this.eliminando.add(id);
    this.cargando = true;
    this.cdr.detectChanges();

    this.hojaService.eliminar(id).subscribe({
      next: () => {
        this.listaHojas = this.listaHojas.filter((h) => h.id !== id);
        this.eliminando.delete(id);
        this.cargando = false;
        this.recalcularFiltros();
        this.cdr.detectChanges();
        this.alert.success(`Hoja "${identificador}" eliminada.`, 'Eliminada');
      },
      error: (err) => {
        this.eliminando.delete(id);
        this.cargando = false;
        this.cdr.detectChanges();
        this.alert.error(
          err?.error?.message || 'No se pudo eliminar la hoja.',
          'Error al eliminar'
        );
      },
    });
  }

  cargarPresupuesto(h: DataSheet): void {
    if (h.id == null || !h.equipment_id || !h.pt) return;
    if (this.presupuestoPorHoja.has(h.id)) return;
    this.hojaService.presupuesto(h.equipment_id, h.pt).subscribe({
      next: (r) => {
        this.presupuestoPorHoja.set(h.id!, r ?? []);
        this.cdr.detectChanges();
      },
      error: () => {
        this.presupuestoPorHoja.set(h.id!, []);
        this.cdr.detectChanges();
      },
    });
  }

  async vincularHoja(h: DataSheet): Promise<void> {
    if (h.id == null) return;

    const values = await this.alert.form({
      title: 'Vincular calibración',
      message: `Vincula la hoja #${h.id} a una calibración existente.`,
      type: 'info',
      confirmText: 'Vincular',
      cancelText: 'Cancelar',
      dismissible: true,
      size: 'md',
      form: {
        columns: 1,
        submitText: 'Vincular',
        validateOnSubmit: true,
        fields: [
          { name: 'calibracion_id', label: 'ID de calibración', type: 'number', required: true, placeholder: 'ej: 12' },
          { name: 'comments', label: 'Comentarios', type: 'textarea', required: false, rows: 3, placeholder: 'Opcional' },
        ],
      },
    });
    if (values === null) return;

    const calibracionId = Number(values['calibracion_id']);
    if (!Number.isFinite(calibracionId)) {
      this.alert.error('El ID de calibración no es válido.', 'Validación');
      return;
    }

    const payload = {
      calibracion_id: calibracionId,
      comments: String(values['comments'] ?? '').trim() || undefined,
    } as unknown as VincularPayload;

    this.hojaService.vincular(h.id, payload).subscribe({
      next: () => {
        this.vinculosPorHoja.delete(h.id!);
        this.cargarVinculos(h.id!);
        this.alert.success('Vínculo creado.', 'OK');
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.alert.error(
          err?.error?.message || 'No se pudo vincular la hoja.',
          'Error al vincular'
        );
      },
    });
  }

  // ── Reportes PDF (Sin cambios, pero mantén tus métodos) ──
  // [Mantén aquí tus métodos: getLogoBase64, generarReporteGeneral, generarReporteIndividual, volver, trackByIndex]

  private async getLogoBase64(): Promise<string | null> {
    try {
      const res = await fetch('/gestion_certificados/logo.png');
      const blob = await res.blob();
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result as string);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    } catch { return null; }
  }

  async generarReporteGeneral(): Promise<void> {
    // [Mismo código que tenías]
    if (this.generandoReporte) return;
    const datos = this.hojasFiltradas;
    if (datos.length === 0) {
      this.alert.warning('No hay hojas para incluir en el reporte.', 'Sin datos');
      return;
    }
    this.generandoReporte = true;
    this.cdr.detectChanges();
    try {
      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const ahora = new Date();
      const logoBase64 = await this.getLogoBase64();
      if (logoBase64) doc.addImage(logoBase64, 'PNG', 250, 10, 30, 15);

      doc.setFontSize(16);
      doc.setTextColor(30, 41, 59);
      doc.text('Reporte General de Hojas de Datos', 14, 20);

      doc.setFontSize(9);
      doc.setTextColor(100, 116, 139);
      doc.text(`Generado: ${ahora.toLocaleString('es-MX')}`, 14, 26);
      doc.text(`Total de registros: ${datos.length}`, 14, 31);

      autoTable(doc, {
        startY: 36,
        head: [['ID', 'Equipo', 'PT', 'Tablas', 'Creado', 'Creado por', 'Modificado', 'Modificado por']],
        body: datos.map((h) => [
          String(h.id ?? ''),
          h.equipment_id ?? '',
          h.pt ?? '',
          String(this.tablasDe(h).length),
          this.formatFechaCorta(this.createdAtDe(h)),
          this.createdByDe(h),
          this.formatFechaCorta(this.updatedAtDe(h)),
          this.updatedByDe(h),
        ]),
        theme: 'grid',
        headStyles: { fillColor: [50, 50, 50], textColor: 255, fontStyle: 'bold', fontSize: 8 },
        styles: { fontSize: 7.5, cellPadding: 1.5, overflow: 'linebreak' },
        margin: { left: 14, right: 14 },
      });

      const totalPages = doc.getNumberOfPages();
      const ph = doc.internal.pageSize.getHeight();
      const pw = doc.internal.pageSize.getWidth();
      for (let i = 1; i <= totalPages; i++) {
        doc.setPage(i);
        doc.setFontSize(8);
        doc.setTextColor(148, 163, 184);
        doc.text(`Página ${i} de ${totalPages}`, pw - 14, ph - 6, { align: 'right' });
        doc.text('Sistema de Hojas de Datos — Reporte generado automáticamente', 14, ph - 6);
      }

      doc.save(`HojasDeDatos_${ahora.toISOString().slice(0, 10)}.pdf`);
      this.alert.success('Reporte general generado.', 'PDF listo');
    } catch (err) {
      console.error('Error al generar el reporte general:', err);
      this.alert.error('No se pudo generar el reporte.', 'Error');
    } finally {
      this.generandoReporte = false;
      this.cdr.detectChanges();
    }
  }

  async generarReporteIndividual(h: DataSheet): Promise<void> {
    // [Mismo código que tenías]
    this.idExpandido = null;
    if (this.generandoReporte) return;
    this.generandoReporte = true;
    this.cdr.detectChanges();
    try {
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const ahora = new Date();
      const logoBase64 = await this.getLogoBase64();
      const pageHeight = doc.internal.pageSize.getHeight();

      if (logoBase64) doc.addImage(logoBase64, 'PNG', 160, 10, 30, 15);
      doc.setFontSize(16);
      doc.setTextColor(30, 41, 59);
      doc.text('Reporte de Hoja de Datos', 14, 20);

      doc.setFontSize(9);
      doc.setTextColor(100, 116, 139);
      doc.text(`Generado: ${ahora.toLocaleString('es-MX')}`, 14, 26);

      autoTable(doc, {
        startY: 32,
        head: [['Información', 'Detalle']],
        body: [
          ['ID', String(h.id ?? '')],
          ['Equipo', h.equipment_id ?? '—'],
          ['PT', h.pt ?? '—'],
          ['Creado', this.formatFechaCorta(this.createdAtDe(h))],
          ['Creado por', this.createdByDe(h)],
          ['Modificado', this.formatFechaCorta(this.updatedAtDe(h))],
          ['Modificado por', this.updatedByDe(h)],
        ],
        theme: 'grid',
        headStyles: { fillColor: [50, 50, 50], textColor: 255, fontStyle: 'bold' },
        styles: { fontSize: 9, cellPadding: 2, textColor: [30, 30, 30] },
        margin: { left: 14, right: 14 },
      });

      let currentY = (doc as any).lastAutoTable.finalY + 8;
      doc.setFontSize(12);
      doc.setTextColor(30, 41, 59);
      doc.text('Tablas de Datos', 14, currentY);
      currentY += 6;

      const tablas = this.tablasDe(h);
      if (tablas.length === 0) {
        doc.setFontSize(9);
        doc.setTextColor(150, 150, 150);
        doc.text('Esta hoja no contiene tablas.', 14, currentY);
      } else {
        for (let i = 0; i < tablas.length; i++) {
          const t = tablas[i];
          const titulo = `${i + 1}. ${this.formatoClaveU(t.clave_u)} (${t.unit ?? 's/u'}) — ref: ${t.ref_value ?? '—'}`;
          const cols = this.columnasDe(t);
          const headers = cols.map((c) => c.label + (c.unit ? ` (${c.unit})` : ''));
          const body = (t.rows ?? []).map((row) => cols.map((c) => this.valorDe(row, c.key)));

          const estimatedHeight = 8 + body.length * 5 + 6;
          if (currentY + estimatedHeight > pageHeight - 15) {
            doc.addPage();
            currentY = 20;
          }

          doc.setFontSize(10);
          doc.setTextColor(30, 30, 30);
          doc.setFont('helvetica', 'bold');
          doc.text(titulo, 14, currentY);
          currentY += 5;

          if (t.comments) {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8.5);
            doc.setTextColor(80, 80, 80);
            const lineas = doc.splitTextToSize(
              `Comentarios: ${t.comments}`,
              doc.internal.pageSize.getWidth() - 28
            );
            lineas.forEach((ln: string) => {
              doc.text(ln, 14, currentY);
              currentY += 4;
            });
          }

          if (headers.length > 0 && body.length > 0) {
            autoTable(doc, {
              startY: currentY + 2,
              head: [headers],
              body,
              theme: 'grid',
              headStyles: { fillColor: [80, 80, 80], textColor: 255, fontSize: 8 },
              styles: { fontSize: 8, cellPadding: 1.5, overflow: 'linebreak', textColor: [30, 30, 30] },
              alternateRowStyles: { fillColor: [245, 245, 245] },
              margin: { left: 14, right: 14 },
            });
            currentY = (doc as any).lastAutoTable.finalY + 8;
          } else {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(9);
            doc.setTextColor(150, 150, 150);
            doc.text('Sin registros en esta tabla.', 18, currentY);
            currentY += 8;
          }
        }
      }

      const totalPages = doc.getNumberOfPages();
      for (let i = 1; i <= totalPages; i++) {
        doc.setPage(i);
        doc.setFontSize(8);
        doc.setTextColor(148, 163, 184);
        doc.text(`Página ${i} de ${totalPages}`, doc.internal.pageSize.getWidth() - 14, pageHeight - 6, { align: 'right' });
      }

      doc.save(`HojaDatos_${h.id ?? 'sinid'}.pdf`);
      this.alert.success('Reporte generado.', 'PDF listo');
    } catch (err) {
      console.error('Error al generar reporte individual:', err);
      this.alert.error('No se pudo generar el reporte.', 'Error');
    } finally {
      this.generandoReporte = false;
      this.cdr.detectChanges();
    }
  }

  volver(): void {
    this.router.navigate(['/inicio']);
  }

  trackByIndex(i: number): number {
    return i;
  }
}

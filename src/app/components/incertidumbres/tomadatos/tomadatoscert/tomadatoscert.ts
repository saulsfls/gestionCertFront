import {
  ChangeDetectorRef,
  Component,
  OnInit,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { forkJoin, of } from 'rxjs';
import { catchError, finalize } from 'rxjs/operators';
import { CertService } from '../../../../services/database/home/cert.service';
import { AlertService } from '../../../../services/core/alert.service';
import { ApiResponse, Column, ResultTable } from '../../../../models/certificado.models';
import { CatalogoService } from '../../../../services/database/home/catalogo.service';
import { HojadatosService } from '../../../../services/database/home/hojadatos.service';
import { DataSheetCreate } from '../../../../models/hojadatos.models';
import {
  EquipmentService,
  PatronCatalogoItem,
} from '../../../../services/database/external/equipment.service';

// Tipos

interface ConfigTablaHoja {
  seleccionada: boolean;
  columnaReferenciaKey: string;
  columnaErrorKey: string;
  columnaIncertidumbreKey: string;
  columnaRangoKey: string;
  filaRangoSeleccionada: number;
}

interface ConfigHoja {
  id: number;
  intervaloBloqueado: boolean;
  todasTienenRangos: boolean;
  selecciones: Record<number, ConfigTablaHoja>;
  guardadaId: number | null;
}

interface DataTableRow {
  clave_u: string[];
  unit: string;
  certificate_id: string;
  table_id: string;
  date_cal: string;
  range: string | null;
  columns: { key: string; label: string; unit: string }[];
  rows: Record<string, any>[];
  ref_value: string;
  calibration_interval: number;
}

interface DataTablePayload {
  'Data Table': DataTableRow[];
}

interface IntervaloUnico {
  valor: string;
  filaIndex: number;
}

/** Resultado de la verificación de unidades de una tabla. */
interface VerificacionUnidades {
  ok: boolean;
  unidad: string;
  motivo?: string;
  detalle?: string;
}

@Component({
  selector: 'app-tomadatoscert',
  standalone: true,
  imports: [FormsModule, CommonModule],
  templateUrl: './tomadatoscert.html',
  styleUrl: './tomadatoscert.css',
})
export class Tomadatoscert implements OnInit {

  // Equipos (catálogo de patrones)
  patronesCatalogo: PatronCatalogoItem[] = [];
  cargandoPatrones = false;
  selectedEquipmentId = '';

  // Tablas
  tablas: ResultTable[] = [];
  filteredTablas: ResultTable[] = [];

  availableTitles: string[] = [];
  availableParameters: string[] = [];
  selectedTitle = '';
  selectedParameter = '';
  cargando = false;

  // Certificados
  certificadosEnProceso = false;
  certificadosPorCc: Record<string, any> = {};

  // Panel
  mostrarPanelConfig = false;
  panelColapsado = false;

  // Hojas de datos
  hojas: ConfigHoja[] = [];
  hojaActivaId = 1;
  private readonly _seleccionVacia: Record<number, ConfigTablaHoja> = {};

  // Estado
  guardandoHoja = false;
  jsonCopiado = false;
  previewJson = '';

  // ── Alias de unidades para normalizar contra el catálogo ──
  private static readonly ALIAS_UNIDADES: Record<string, string> = {
    '%': '%', 'PCT': '%', 'PERCENT': '%', 'PORCIENTO': '%', 'PORCENTAJE': '%',
    'V': 'V', 'VOLT': 'V', 'VOLTS': 'V', 'VOLTIO': 'V', 'VOLTIOS': 'V',
    'MV': 'mV', 'KV': 'kV', 'UV': 'µV', 'µV': 'µV', 'ΜV': 'µV',
    'A': 'A', 'AMP': 'A', 'AMPER': 'A', 'AMPERIO': 'A', 'AMPERIOS': 'A',
    'MA': 'mA', 'UA': 'µA', 'µA': 'µA', 'ΜA': 'µA', 'KA': 'kA',
    'OHM': 'Ω', 'OHMS': 'Ω', 'Ω': 'Ω', 'KOHM': 'kΩ', 'MOHM': 'MΩ',
    'HZ': 'Hz', 'KHZ': 'kHz', 'MHZ': 'MHz', 'GHZ': 'GHz',
    'W': 'W', 'MW': 'mW', 'KW': 'kW',
    'PA': 'Pa', 'KPA': 'kPa', 'MPA': 'MPa', 'BAR': 'bar', 'MBAR': 'mbar', 'PSI': 'psi',
    '°C': '°C', 'C': '°C', 'CELSIUS': '°C',
    '°F': '°F', 'F': '°F', 'FAHRENHEIT': '°F',
    'K': 'K', 'KELVIN': 'K',
    'S': 's', 'SEG': 's', 'SEGUNDO': 's', 'SEGUNDOS': 's',
    'MM': 'mm', 'CM': 'cm', 'M': 'm', 'KM': 'km',
    'G': 'g', 'KG': 'kg', 'MG': 'mg', 'UG': 'µg', 'µG': 'µg', 'ΜG': 'µg',
    'N': 'N', 'KN': 'kN', 'MN': 'mN',
    'RPM': 'rpm', 'DB': 'dB', 'DBM': 'dBm',
  };

  constructor(
    private readonly cert: CertService,
    private readonly alert: AlertService,
    private readonly cdr: ChangeDetectorRef,
    public readonly catalogo: CatalogoService,
    private readonly hojaService: HojadatosService,
    private readonly equipmentService: EquipmentService
  ) {}

  ngOnInit(): void {
    this.catalogo.cargarCatalogo().subscribe({
      next: () => this.cargarEquipos(),
      error: (err) => {
        console.error('Error cargando catálogo:', err);
        this.alert.error(
          'No se pudo cargar el catálogo de títulos/unidades.',
          'Catálogo'
        );
        this.cargarEquipos();
      }
    });
  }


  // Getters de hoja activa

  get hojaActiva(): ConfigHoja | undefined {
    return this.hojas.find(h => h.id === this.hojaActivaId);
  }

  get seleccionHoja(): Record<number, ConfigTablaHoja> {
    return this.hojaActiva?.selecciones ?? this._seleccionVacia;
  }

  get etiquetaMensurando(): string {
    if (!this.selectedTitle) return '';
    return this.selectedParameter
      ? `${this.selectedTitle} — ${this.selectedParameter}`
      : this.selectedTitle;
  }

  get hayTablasSeleccionadas(): boolean {
    return Object.values(this.seleccionHoja).some(c => c.seleccionada);
  }

  get tablasSeleccionadasCount(): number {
    return Object.values(this.seleccionHoja).filter(c => c.seleccionada).length;
  }

  get certificadosSeleccionadosCount(): number {
    const ccs = new Set<string>();
    this.filteredTablas.forEach((tabla, idx) => {
      const sel = this.seleccionHoja[idx];
      if (!sel?.seleccionada) return;
      if (tabla.cc_id) ccs.add(tabla.cc_id);
    });
    return ccs.size;
  }

  get hayAlMenosDosCertificados(): boolean {
    return this.certificadosSeleccionadosCount >= 2;
  }

  get puedeGuardar(): boolean {
    return this.hojas.length > 0 && !this.guardandoHoja;
  }

  get ptUnicoSeleccionado(): string | null {
    const pts = new Set<string>();
    this.filteredTablas.forEach((tabla, idx) => {
      const sel = this.seleccionHoja[idx];
      if (!sel?.seleccionada) return;
      const raw = tabla.pt;
      const pt = (raw === null || raw === undefined) ? '' : String(raw).trim();
      if (pt && pt.toUpperCase() !== 'NA' && pt.toUpperCase() !== 'N/A') {
        pts.add(pt);
      }
    });
    return pts.size === 1 ? Array.from(pts)[0] : null;
  }

  get jsonPreview(): string {
    try {
      return JSON.stringify(this.construirPayloadCompleto(), null, 2);
    } catch {
      return '{}';
    }
  }


  // Carga de equipos (catálogo de patrones)

  private cargarEquipos(): void {
    this.cargandoPatrones = true;
    this.refresh();

    this.equipmentService.getCatalogoPatrones()
      .pipe(finalize(() => { this.cargandoPatrones = false; this.refresh(); }))
      .subscribe({
        next: (items: PatronCatalogoItem[]) => {
          this.patronesCatalogo = items;
          this.refresh();
        },
        error: (err) => {
          console.error('Error cargando catálogo de patrones:', err);
          this.alert.error('No se pudieron cargar los equipos.', 'Error de carga');
          this.refresh();
        },
      });
  }

  /** Texto a mostrar en el <select> para un patrón. */
  etiquetaEquipo(id: string): string {
    const item = this.patronesCatalogo.find(p => p.id === id);
    const nombre = item?.name?.trim();
    return nombre && nombre !== id ? `${nombre} (${id})` : id;
  }

  onEquipmentChange(): void {
    this.selectedTitle = '';
    this.selectedParameter = '';
    this.tablas = [];
    this.filteredTablas = [];
    this.availableTitles = [];
    this.availableParameters = [];
    this.certificadosPorCc = {};
    this.certificadosEnProceso = false;
    this.hojas = [];
    this.hojaActivaId = 1;
    this.mostrarPanelConfig = false;
    this.panelColapsado = false;

    if (!this.selectedEquipmentId) {
      this.refresh();
      return;
    }

    this.cargando = true;
    this.refresh();

    this.cert.obtenerTablas(this.selectedEquipmentId)
      .pipe(finalize(() => { this.cargando = false; this.refresh(); }))
      .subscribe({
        next: (response: ApiResponse<ResultTable[]>) => {
          if (response.ok && response.data?.length) {
            this.tablas = response.data;
            this.filteredTablas = [...this.tablas];
            this.construirTitulos();
            this.alert.success(
              `Se cargaron ${this.tablas.length} tabla${this.tablas.length === 1 ? '' : 's'} del equipo ${this.selectedEquipmentId}.`,
              'Tablas cargadas'
            );
          } else {
            this.alert.info(
              response.message ?? `El equipo ${this.selectedEquipmentId} no tiene tablas asociadas.`,
              'Sin datos'
            );
          }
        },
        error: (err) => {
          console.error(err);
          this.alert.error(
            err?.error?.message ?? 'Error al obtener las tablas del equipo',
            'Error de conexión'
          );
        }
      });
  }


  // Títulos / parámetros

  private construirTitulos(): void {
    const titulosCatalogo = this.catalogo.listaTitulos().map(t => t.displayName);
    const titulosPresentes = Array.from(
      new Set(this.tablas.map(t => t.title).filter(Boolean))
    );
    const titulosDisponibles = titulosCatalogo.filter(t =>
      titulosPresentes.includes(t)
    );
    const hayDesconocidos = titulosPresentes.some(
      t => !titulosCatalogo.includes(t)
    );
    this.availableTitles = hayDesconocidos
      ? [...titulosDisponibles, 'Other']
      : titulosDisponibles;
  }

  private calcularParametros(titulo: string): string[] {
    if (!titulo) return [];
    const titulosCatalogo = this.catalogo.listaTitulos().map(t => t.displayName);
    const parametrosCatalogo = this.catalogo.subparametrosDe(titulo).map(
      s => s.displayName
    );

    if (titulo === 'Other') {
      const params = new Set<string>();
      this.tablas
        .filter(t => !titulosCatalogo.includes(t.title))
        .forEach(t => { if (t.parameter) params.add(t.parameter); });
      return Array.from(params).sort();
    }

    if (parametrosCatalogo.length === 0) {
      const params = new Set<string>();
      this.tablas
        .filter(t => t.title === titulo)
        .forEach(t => { if (t.parameter) params.add(t.parameter); });
      return Array.from(params).sort();
    }

    const presentes = new Set(
      this.tablas.filter(t => t.title === titulo).map(t => t.parameter)
    );
    const coincidentes = parametrosCatalogo.filter(p => presentes.has(p));
    const extras = Array.from(presentes).filter(
      p => !parametrosCatalogo.includes(p)
    );
    return extras.length ? [...coincidentes, 'Other'] : coincidentes;
  }

  onTitleChange(): void {
    this.selectedParameter = '';
    this.availableParameters = this.calcularParametros(this.selectedTitle);
    this.aplicarFiltros();
  }

  onParameterChange(): void {
    this.aplicarFiltros();
  }


  // Filtros

  private aplicarFiltros(): void {
    const titulosCatalogo = this.catalogo.listaTitulos().map(t => t.displayName);

    this.filteredTablas = this.tablas.filter(t => {
      if (this.selectedTitle === 'Other') {
        if (titulosCatalogo.includes(t.title)) return false;
      } else if (this.selectedTitle) {
        if (t.title !== this.selectedTitle) return false;
      }

      if (this.selectedParameter === 'Other') {
        if (this.selectedTitle !== 'Other') {
          const esperados = this.catalogo
            .subparametrosDe(this.selectedTitle)
            .map(s => s.displayName);
          if (esperados.includes(t.parameter)) return false;
        }
      } else if (this.selectedParameter) {
        if (t.parameter !== this.selectedParameter) return false;
      }

      return true;
    });

    this.hojas = [];
    this.hojaActivaId = 1;
    if (this.filteredTablas.length) {
      this.hojas = [this.crearHoja(1)];
    }

    if (this.selectedTitle) {
      this.cargarCertificadosDeTablas();
    } else {
      this.certificadosEnProceso = false;
      this.certificadosPorCc = {};
      this.refresh();
    }
  }

  resetFiltros(): void {
    this.selectedTitle = '';
    this.selectedParameter = '';
    this.availableParameters = [];
    this.filteredTablas = [...this.tablas];
    this.certificadosPorCc = {};
    this.certificadosEnProceso = false;
    this.hojas = [];
    this.hojaActivaId = 1;
    if (this.filteredTablas.length) {
      this.hojas = [this.crearHoja(1)];
    }
    this.cerrarPanelConfig();
    this.refresh();
    this.alert.info('Filtros restablecidos.', 'Sin filtros');
  }


  // Certificados

  private cargarCertificadosDeTablas(): void {
    if (!this.selectedTitle) return;

    const ccs = Array.from(
      new Set(this.filteredTablas.map(t => t.cc_id).filter((cc): cc is string => !!cc))
    );
    const pendientes = ccs.filter(cc => !(cc in this.certificadosPorCc));

    if (!pendientes.length) {
      this.certificadosEnProceso = false;
      this.refresh();
      return;
    }

    this.certificadosEnProceso = true;
    this.refresh();

    const peticiones$ = pendientes.map(cc =>
      this.cert.obtenerCertificadoCc(cc).pipe(
        catchError(err => {
          console.error(`Error al obtener certificado ${cc}`, err);
          return of({ ok: false, data: null });
        })
      )
    );

    forkJoin(peticiones$)
      .pipe(finalize(() => { this.certificadosEnProceso = false; this.refresh(); }))
      .subscribe({
        next: (respuestas) => {
          const nuevos = { ...this.certificadosPorCc };
          respuestas.forEach((response, index) => {
            const cc = pendientes[index];
            nuevos[cc] = (response && response.ok && response.data) ? response.data : null;
          });
          this.certificadosPorCc = nuevos;
        }
      });
  }

  getCertificado(tabla: ResultTable): any {
    const cc = tabla?.cc_id;
    if (!cc) return null;
    return this.certificadosPorCc[cc] ?? null;
  }


  // Helpers

  formatColumnLabel(col: Column | undefined): string {
    if (!col) return '';
    const label = col.label || col.key || '';
    const unit = (col as any)?.unit;
    const unitStr = unit === null || unit === undefined ? '' : String(unit).trim();
    if (!unitStr || unitStr.toUpperCase() === 'N/A') return label;
    return `${label} (${unitStr})`;
  }

  getCellValue(row: Record<string, any>, col: Column): string {
    const v = row?.[col.key];
    if (v === null || v === undefined || v === '') return '—';
    return String(v);
  }

  formatearFecha(fecha: string | Date | null | undefined): string {
    if (!fecha) return 'N/A';
    const d = fecha instanceof Date ? fecha : new Date(fecha);
    if (isNaN(d.getTime())) return 'N/A';
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    return `${dd}/${mm}/${d.getFullYear()}`;
  }


  // Normalización y validación de unidades

  private normalizarUnidadContraCatalogo(raw: any): string {
    if (raw === null || raw === undefined) return '';
    const s = String(raw).trim();
    if (!s) return '';
    const upper = s.toUpperCase();

    if (this.esUnidadPlaceholder(upper)) return '';

    const unidadesCatalogo = this.catalogo.todasLasUnidades();
    const directo = unidadesCatalogo.find(u => u === s);
    if (directo) return directo;

    const ci = unidadesCatalogo.find(u => u.toLowerCase() === s.toLowerCase());
    if (ci) return ci;

    const canonico = Tomadatoscert.ALIAS_UNIDADES[upper];
    if (canonico) {
      const enCatalogo = unidadesCatalogo.find(u => u === canonico)
        ?? unidadesCatalogo.find(u => u.toLowerCase() === canonico.toLowerCase());
      return enCatalogo ?? canonico;
    }

    return upper;
  }

  private obtenerUnidadColumna(col: Column | undefined): string {
    if (!col) return '';
    const candidatos = [
      (col as any).unit,
      (col as any).unidad,
      (col as any).units,
      (col as any).unidades,
      (col as any).measurement_unit,
      (col as any).measurement_units,
      (col as any).unit_of_measure,
    ];
    for (const c of candidatos) {
      const norm = this.normalizarUnidadContraCatalogo(c);
      if (norm) return norm;
    }
    return '';
  }

  private verificarUnidadesTabla(
    tabla: ResultTable,
    sel: ConfigTablaHoja
  ): VerificacionUnidades {
    const colError = tabla.columns.find(c => c.key === sel.columnaErrorKey);
    const colInc   = tabla.columns.find(c => c.key === sel.columnaIncertidumbreKey);

    if (!colError) {
      return { ok: false, unidad: '', motivo: 'no se seleccionó la columna de Error.' };
    }
    if (!colInc) {
      return { ok: false, unidad: '', motivo: 'no se seleccionó la columna de Incertidumbre.' };
    }

    const uErr = this.obtenerUnidadColumna(colError);
    const uInc = this.obtenerUnidadColumna(colInc);

    if (!uErr || !uInc) {
      const faltantes: string[] = [];
      if (!uErr) faltantes.push(`Error ("${colError.label ?? colError.key}")`);
      if (!uInc) faltantes.push(`Incertidumbre ("${colInc.label ?? colInc.key}")`);
      return {
        ok: false,
        unidad: '',
        motivo:
          `faltan unidades declaradas en el certificado para: ${faltantes.join(' y ')}. ` +
          `Complete los datos del certificado antes de guardar la hoja.`,
        detalle: `Error="${uErr || '∅'}" | Incertidumbre="${uInc || '∅'}"`
      };
    }

    if (uErr !== uInc) {
      return {
        ok: false,
        unidad: '',
        motivo:
          `las unidades de Error (${uErr}) e Incertidumbre (${uInc}) no coinciden. ` +
          `Ambas columnas deben estar en la misma unidad.`,
        detalle: `Error=${uErr} | Incertidumbre=${uInc}`
      };
    }

    return { ok: true, unidad: uErr };
  }

  private verificarUnidadesDeHoja(
    hoja: ConfigHoja
  ): { tabla: number; motivo: string; detalle?: string } | null {
    for (let idx = 0; idx < this.filteredTablas.length; idx++) {
      const sel = hoja.selecciones[idx];
      if (!sel?.seleccionada) continue;
      const tabla = this.filteredTablas[idx];
      const v = this.verificarUnidadesTabla(tabla, sel);
      if (!v.ok) {
        return { tabla: idx + 1, motivo: v.motivo ?? 'unidades inválidas', detalle: v.detalle };
      }
    }
    return null;
  }


  // Hojas de datos (múltiples)

  private crearHoja(id: number): ConfigHoja {
    const selecciones: Record<number, ConfigTablaHoja> = {};
    this.filteredTablas.forEach((tabla, idx) => {
      selecciones[idx] = this.crearSeleccionTabla(tabla);
    });
    return {
      id,
      intervaloBloqueado: false,
      todasTienenRangos: true,
      selecciones,
      guardadaId: null
    };
  }

  private obtenerIntervaloCalibracion(cert: any): number {
    if (!cert) {
      const msg =
        'No hay certificado asociado a la tabla. No se puede obtener el intervalo de calibración.';
      this.alert.error(msg, 'Error al obtener el intervalo de calibración');
      throw new Error(msg);
    }

    const raw = cert.calibration_interval;
    const n = Number(raw);

    if (
      raw === null ||
      raw === undefined ||
      raw === '' ||
      !Number.isFinite(n) ||
      n <= 0
    ) {
      const cc = cert.cc ?? '(sin CC)';
      const msg = `El certificado ${cc} no tiene un "calibration_interval" válido (valor: ${raw}).`;
      this.alert.error(msg, 'Error al obtener el intervalo de calibración');
      throw new Error(msg);
    }

    return n;
  }

  private crearSeleccionTabla(tabla: ResultTable): ConfigTablaHoja {
    const colRef = this.detectarColumnaReferencia(tabla);
    const colError = this.detectarColumnaError(tabla);
    const colInc = this.detectarColumnaIncertidumbre(tabla);
    const colRango = tabla.columns[0];

    return {
      seleccionada: true,
      columnaReferenciaKey: colRef?.key ?? tabla.columns[0]?.key ?? '',
      columnaErrorKey: colError?.key ?? tabla.columns[0]?.key ?? '',
      columnaIncertidumbreKey: colInc?.key ?? tabla.columns[0]?.key ?? '',
      columnaRangoKey: colRango?.key ?? '',
      filaRangoSeleccionada: 0,
    };
  }

  private detectarColumnaReferencia(tabla: ResultTable): Column | undefined {
    return tabla.columns.find(c =>
      /patr[oó]n|valor.*referencia|referencia.*magnitud|nominal|reference/i.test(c.key) ||
      /patr[oó]n|valor.*referencia|referencia.*magnitud|nominal|reference/i.test(c.label ?? '')
    );
  }

  private detectarColumnaError(tabla: ResultTable): Column | undefined {
    return tabla.columns.find(c =>
      /error|err\b|desviaci|sesgo/i.test(c.key) ||
      /error|err\b|desviaci|sesgo/i.test(c.label ?? '')
    );
  }

  private detectarColumnaIncertidumbre(tabla: ResultTable): Column | undefined {
    return tabla.columns.find(c =>
      /incert|uncert|^u(_|$)/i.test(c.key) ||
      /incert|uncert/i.test(c.label ?? '')
    );
  }

  nuevoHoja(): void {
    const nextId = this.hojas.length ? Math.max(...this.hojas.map(h => h.id)) + 1 : 1;
    const nueva = this.crearHoja(nextId);
    this.hojas.push(nueva);
    this.hojaActivaId = nextId;
    this.refresh();
    this.alert.success(
      `Se creó la hoja #${nextId}. Configura las tablas y presiona "Guardar".`,
      'Nueva hoja'
    );
  }

  seleccionarHoja(id: number): void {
    this.hojaActivaId = id;
    this.refresh();
  }

  eliminarHoja(id: number, event?: Event): void {
    event?.stopPropagation();
    if (this.hojas.length <= 1) {
      this.alert.warning('Debe existir al menos una hoja de datos.');
      return;
    }
    this.hojas = this.hojas.filter(h => h.id !== id);
    if (this.hojaActivaId === id) {
      this.hojaActivaId = this.hojas[0].id;
    }
    this.refresh();
    this.alert.info(`Hoja #${id} eliminada.`, 'Eliminada');
  }


  // Panel

  abrirPanelConfig(): void {
    if (!this.filteredTablas.length) {
      this.alert.warning('No hay tablas para configurar.');
      return;
    }
    if (!this.hojas.length) {
      this.hojas = [this.crearHoja(1)];
      this.hojaActivaId = 1;
    }
    if (!this.hojas.find(h => h.id === this.hojaActivaId)) {
      this.hojaActivaId = this.hojas[0].id;
    }
    this.mostrarPanelConfig = true;
    this.panelColapsado = false;
    this.refresh();
  }

  cerrarPanelConfig(): void {
    this.mostrarPanelConfig = false;
    this.panelColapsado = false;
    this.refresh();
  }

  togglePanelConfig(): void {
    this.panelColapsado = !this.panelColapsado;
    this.refresh();
  }


  // Config por tabla

  toggleTablaConfig(index: number): void {
    const sel = this.seleccionHoja[index];
    if (!sel) return;
    sel.seleccionada = !sel.seleccionada;
    this.refresh();
  }

  onConfigChange(): void {
    this.refresh();
  }

  onToggleTodasTienenRangos(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    const hoja = this.hojaActiva;
    if (!hoja) return;
    hoja.todasTienenRangos = checked;

    if (!checked) {
      Object.values(hoja.selecciones).forEach(s => {
        s.filaRangoSeleccionada = 0;
      });
    }
    this.refresh();
  }

  tablaTieneRangos(index: number): boolean {
    return this.hojaActiva?.todasTienenRangos !== false;
  }


  // Rangos por tabla

  getIntervalosUnicos(index: number): IntervaloUnico[] {
    const tabla = this.filteredTablas[index];
    const sel = this.seleccionHoja[index];
    if (!tabla || !sel) return [];

    const colKey = sel.columnaRangoKey;
    if (!colKey) return [];

    const vistos = new Map<string, IntervaloUnico>();

    (tabla.rows ?? []).forEach((row, r) => {
      const raw = String(row[colKey] ?? '').trim();
      if (!raw) return;
      const norm = this.normalizarRango(raw);
      if (!vistos.has(norm)) {
        vistos.set(norm, { valor: raw, filaIndex: r });
      }
    });

    return Array.from(vistos.values());
  }

  onFilaRangoChange(index: number, valor: string): void {
    const tabla = this.filteredTablas[index];
    const sel = this.seleccionHoja[index];
    if (!tabla || !sel) return;

    const norm = this.normalizarRango(valor);
    const filaIndex = tabla.rows.findIndex(row =>
      this.normalizarRango(String(row[sel.columnaRangoKey] ?? '')) === norm
    );

    if (filaIndex >= 0) {
      sel.filaRangoSeleccionada = filaIndex;
    }
    this.refresh();
  }

  getRangoSeleccionado(index: number): string {
    const tabla = this.filteredTablas[index];
    const sel = this.seleccionHoja[index];
    if (!tabla || !sel) return '';
    if (!this.tablaTieneRangos(index)) return 'Toda la tabla';
    const val = this.getValorCelda(tabla, sel.filaRangoSeleccionada, sel.columnaRangoKey);
    return this.formatearValor(val);
  }

  private normalizarRango(v: string): string {
    return String(v ?? '')
      .replace(/\s+/g, '')
      .replace(/±/g, '')
      .toLowerCase();
  }


  // Filas usadas para el cálculo

  private obtenerFilasUsadas(tabla: ResultTable, sel: ConfigTablaHoja): Record<string, any>[] {
    const tieneRangos = this.hojaActiva?.todasTienenRangos !== false;
    if (!tieneRangos) return tabla.rows ?? [];

    const rangoObjetivo = String(
      this.getValorCelda(tabla, sel.filaRangoSeleccionada, sel.columnaRangoKey) ?? ''
    ).trim();
    if (!rangoObjetivo) return [];

    const normObjetivo = this.normalizarRango(rangoObjetivo);

    return (tabla.rows ?? []).filter(row => {
      const rangoFila = String(row[sel.columnaRangoKey] ?? '').trim();
      return this.normalizarRango(rangoFila) === normObjetivo;
    });
  }


  // ref_value: min-max del certificado

  private obtenerRefValue(
    tabla: ResultTable,
    sel: ConfigTablaHoja,
    cert: any
  ): { min: number | null; max: number | null; unidad: string } {
    const filas = this.obtenerFilasUsadas(tabla, sel);
    const unidad = this.obtenerUnidadPorTabla(tabla, cert);

    let min = Infinity;
    let max = -Infinity;
    for (const row of filas) {
      const raw = row[sel.columnaReferenciaKey];
      if (raw == null || String(raw).trim() === '') continue;
      const num = this.parsearNumero(raw);
      if (!isFinite(num)) continue;
      if (num < min) min = num;
      if (num > max) max = num;
    }

    if (!isFinite(min) || !isFinite(max)) return { min: null, max: null, unidad };
    return { min, max, unidad };
  }

  private parsearNumero(raw: any): number {
    if (raw === null || raw === undefined) return NaN;
    if (typeof raw === 'number') return raw;
    const s = String(raw).replace(',', '.');
    const match = s.match(/-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/);
    if (!match) return NaN;
    return Number(match[0]);
  }

  private obtenerUnidadPorTabla(tabla: ResultTable, cert?: any): string {
    const unitTabla = (tabla as any)?.unit;
    const normTabla = this.normalizarUnidadContraCatalogo(unitTabla);
    if (normTabla) return normTabla;

    if (cert) {
      const candidatos = [
        cert.unit,
        cert.unidad,
        cert.units,
        cert.unidades,
        cert.measurement_unit,
        cert.measurement_units,
        cert.unit_of_measure,
      ];
      for (const c of candidatos) {
        const norm = this.normalizarUnidadContraCatalogo(c);
        if (norm) return norm;
      }
    }

    return '';
  }

  private esUnidadPlaceholder(s: string): boolean {
    const u = s.trim().toUpperCase();
    return (
      u === '' ||
      u === 'N/A' ||
      u === 'NA' ||
      u === 'NULL' ||
      u === 'UNIDAD' ||
      u === 'UNITS' ||
      u === 'UNIT' ||
      u === 'ETIQUETA' ||
      u === 'LABEL'
    );
  }

  private construirRefValueString(
    ref: { min: number | null; max: number | null; unidad: string }
  ): string {
    if (ref.min === null || ref.max === null) return '';
    const rango = ref.min === ref.max ? `${ref.min}` : `${ref.min}-${ref.max}`;
    return ref.unidad ? `${rango} ${ref.unidad}` : rango;
  }


  // Construcción del payload

  private construirDataTablePayload(): DataTablePayload {
    const hoja = this.hojaActiva;
    const dataTable: DataTableRow[] = [];

    if (!hoja) return { 'Data Table': [] };

    this.filteredTablas.forEach((tabla, idx) => {
      const sel = hoja.selecciones[idx];
      if (!sel?.seleccionada) return;

      const cert = this.getCertificado(tabla);
      const colError = tabla.columns.find(c => c.key === sel.columnaErrorKey);
      const colInc   = tabla.columns.find(c => c.key === sel.columnaIncertidumbreKey);

      const unidadTabla = this.obtenerUnidadPorTabla(tabla, cert);

      const verificacion = this.verificarUnidadesTabla(tabla, sel);
      const unidadColumnas = verificacion.ok ? verificacion.unidad : '';

      const intervalo = this.obtenerIntervaloCalibracion(cert);

      const certificadoId =
        cert?.cc || cert?.certificate_id || tabla.cc_id || '';
      const tableId = tabla.table_id || '';
      const dateCal = cert?.date_cal || cert?.date_cc || (tabla as any).date_cal || '';

      const refInfo = this.obtenerRefValue(tabla, sel, cert);
      const refValue = this.construirRefValueString(refInfo);

      const filasUsadas = this.obtenerFilasUsadas(tabla, sel);
      const rangoStr = this.tablaTieneRangos(idx)
        ? this.getRangoSeleccionado(idx)
        : null;

      const columns = [
        { key: 'error',         label: 'Error',         unit: unidadColumnas },
        { key: 'incertidumbre', label: 'Incertidumbre', unit: unidadColumnas }
      ];

      const rows = filasUsadas.map(row => ({
        error:         colError ? row[colError.key] : null,
        incertidumbre: colInc   ? row[colInc.key]   : null
      }));

      dataTable.push({
        clave_u: ['U1', 'U2', 'U3', 'U4'],
        unit: unidadTabla,
        certificate_id: certificadoId,
        table_id: tableId,
        date_cal: dateCal,
        range: rangoStr,
        ref_value: refValue,
        calibration_interval: intervalo,
        columns,
        rows
      });
    });

    return { 'Data Table': dataTable };
  }

  private construirPayloadCompleto(): Record<string, unknown> {
    return {
      equipment_id: this.selectedEquipmentId || '',
      pt: this.ptUnicoSeleccionado ?? '',
      data: this.construirDataTablePayload()
    };
  }


  // Sombreado (estilo cmcparams)

  getCellClasses(tableIndex: number, rowIndex: number, colKey: string): Record<string, boolean> {
    const classes: Record<string, boolean> = {};
    const tabla = this.filteredTablas[tableIndex];
    const sel = this.seleccionHoja[tableIndex];
    if (!tabla || !sel?.seleccionada) return classes;

    const filasUsadas = this.obtenerFilasUsadas(tabla, sel);
    const filaActual = tabla.rows[rowIndex];
    const enUso = filasUsadas.includes(filaActual);

    if (enUso) {
      classes['cell-fila-usada'] = true;
      if (colKey === sel.columnaReferenciaKey) classes['cell-referencia'] = true;
      if (colKey === sel.columnaErrorKey) classes['cell-error'] = true;
      if (colKey === sel.columnaIncertidumbreKey) classes['cell-incertidumbre'] = true;
      if (colKey === sel.columnaRangoKey && this.tablaTieneRangos(tableIndex)) {
        classes['cell-rango'] = true;
      }
    } else if (sel.seleccionada) {
      classes['cell-no-usada'] = true;
    }

    return classes;
  }


  actualizarPreviewJson(): void {
    try {
      this.previewJson = JSON.stringify(this.construirPayloadCompleto(), null, 2);
    } catch {
      this.previewJson = '{}';
    }
  }

  copiarJson(): void {
    if (!this.hayTablasSeleccionadas) {
      this.alert.warning('Selecciona al menos una tabla antes de copiar el JSON.');
      return;
    }
    if (!this.hayAlMenosDosCertificados) {
      this.alert.warning(
        'Se necesitan al menos 2 certificados distintos para generar la hoja de datos.',
        'Certificados insuficientes'
      );
      return;
    }
    if (!this.rangosCoinciden) {
      this.alert.warning(
        `Las tablas seleccionadas tienen rangos distintos: ${this.rangosDistintos.join(', ')}.`,
        'Rangos inconsistentes'
      );
      return;
    }

    const hoja = this.hojaActiva;
    if (hoja) {
      const errUnidades = this.verificarUnidadesDeHoja(hoja);
      if (errUnidades) {
        this.alert.error(
          `Tabla #${errUnidades.tabla}: ${errUnidades.motivo}` +
          (errUnidades.detalle ? `\n\n${errUnidades.detalle}` : ''),
          'Unidades inválidas'
        );
        return;
      }
    }

    for (let idx = 0; idx < this.filteredTablas.length; idx++) {
      const sel = this.seleccionHoja[idx];
      if (!sel?.seleccionada) continue;
      const tabla = this.filteredTablas[idx];
      const cert = this.getCertificado(tabla);
      try {
        this.obtenerIntervaloCalibracion(cert);
      } catch {
        return;
      }
    }

    this.actualizarPreviewJson();

    const texto = this.previewJson;

    navigator.clipboard.writeText(texto).then(() => {
      this.jsonCopiado = true;
      this.alert.success('JSON copiado al portapapeles.', 'Copiado');
      setTimeout(() => {
        this.jsonCopiado = false;
      }, 2000);
    }).catch(err => {
      console.error('Error al copiar:', err);
      this.alert.error('No se pudo copiar al portapapeles.', 'Error');
    });
  }

  private obtenerRangosSeleccionados(): Set<string> {
    const hoja = this.hojaActiva;
    if (!hoja || hoja.todasTienenRangos === false) return new Set();

    const rangos = new Set<string>();
    this.filteredTablas.forEach((tabla, idx) => {
      const sel = hoja.selecciones[idx];
      if (!sel?.seleccionada) return;

      const valorRango = String(
        this.getValorCelda(tabla, sel.filaRangoSeleccionada, sel.columnaRangoKey) ?? ''
      ).trim();

      if (valorRango) {
        rangos.add(this.normalizarRango(valorRango));
      }
    });
    return rangos;
  }

  get rangosCoinciden(): boolean {
    const hoja = this.hojaActiva;
    if (!hoja || hoja.todasTienenRangos === false) return true;
    return this.obtenerRangosSeleccionados().size <= 1;
  }

  get rangosDistintos(): string[] {
    return Array.from(this.obtenerRangosSeleccionados());
  }


  // Guardar hojas

  async guardarTodasLasHojas(): Promise<void> {
    if (!this.hojas.length) {
      this.alert.warning('No hay hojas de datos para guardar.', 'Sin hojas');
      return;
    }

    const confirmado = await this.confirmarGuardadoTodasLasHojas();
    if (!confirmado) return;

    const invalidas: { id: number; motivo: string }[] = [];
    for (const hoja of this.hojas) {
      const motivo = this.validarHoja(hoja);
      if (motivo) {
        invalidas.push({ id: hoja.id, motivo });
      }
    }

    if (invalidas.length) {
      const detalle = invalidas.map(i => `Hoja #${i.id}: ${i.motivo}`).join('\n');
      this.alert.error(
        `No se pueden guardar las hojas porque hay errores:\n\n${detalle}`,
        'Validación fallida'
      );
      return;
    }

    this.guardandoHoja = true;
    this.refresh();

    const exitosas: number[] = [];
    const fallidas: { id: number; motivo: string }[] = [];

    for (const hoja of this.hojas) {
      try {
        const ptUnico = this.obtenerPtUnicoParaHoja(hoja);
        if (!ptUnico) {
          fallidas.push({ id: hoja.id, motivo: 'no se pudo determinar el PT' });
          continue;
        }

        const dataTable = this.construirDataTablePayloadParaHoja(hoja);

        const payload: DataSheetCreate = {
          equipment_id: this.selectedEquipmentId,
          pt: ptUnico,
          data: dataTable as unknown as Record<string, unknown>,
        } as DataSheetCreate;

        const nuevaHoja = await this.hojaService.crear(payload).toPromise();

        if (nuevaHoja) {
          hoja.guardadaId = nuevaHoja.id ?? null;
          exitosas.push(hoja.id);
        } else {
          fallidas.push({ id: hoja.id, motivo: 'respuesta vacía del servicio' });
        }
      } catch (err: any) {
        const motivo =
          err?.error?.message ?? err?.message ?? 'error desconocido';
        fallidas.push({ id: hoja.id, motivo });
      }
    }

    this.guardandoHoja = false;
    this.refresh();

    if (fallidas.length === 0) {
      this.alert.success(
        `Se guardaron correctamente ${exitosas.length} hoja${exitosas.length === 1 ? '' : 's'} de datos.`,
        'Guardado exitoso'
      );
    } else if (exitosas.length === 0) {
      this.alert.error(
        `No se pudo guardar ninguna hoja.\n\n` +
        fallidas.map(f => `Hoja #${f.id}: ${f.motivo}`).join('\n'),
        'Error al guardar'
      );
    } else {
      this.alert.warning(
        `Se guardaron ${exitosas.length} de ${this.hojas.length} hojas.\n\n` +
        `Fallidas:\n` +
        fallidas.map(f => `Hoja #${f.id}: ${f.motivo}`).join('\n'),
        'Guardado parcial'
      );
    }
  }

  private async confirmarGuardadoTodasLasHojas(): Promise<boolean> {
    const total = this.hojas.length;
    if (total === 0) return false;

    const hojaActiva = this.hojaActiva;
    const detalle = this.hojas
      .map(h => {
        const seleccionadas = Object.values(h.selecciones).filter(s => s.seleccionada).length;
        const estado = h.guardadaId ? `ya guardada (ID ${h.guardadaId})` : 'pendiente';
        const activa = h.id === hojaActiva?.id ? ' ← activa' : '';
        return `• Hoja #${h.id}: ${seleccionadas} tabla(s), ${estado}${activa}`;
      })
      .join('\n');

    try {
      return await this.alert.confirm(
        `Se van a guardar ${total} hoja${total === 1 ? '' : 's'} de datos:\n\n` +
        `${detalle}\n\n` +
        `Las hojas ya guardadas se volverán a crear con un nuevo ID.\n\n` +
        `¿Deseas continuar?`,
        'Confirmar guardado de hojas'
      );
    } catch (e) {
      console.error('[Tomadatoscert] Error al mostrar la confirmación:', e);
      return false;
    }
  }

  private validarHoja(hoja: ConfigHoja): string | null {
    const haySeleccionadas = Object.values(hoja.selecciones).some(s => s.seleccionada);
    if (!haySeleccionadas) {
      return 'no tiene tablas seleccionadas';
    }

    const ccs = new Set<string>();
    this.filteredTablas.forEach((tabla, idx) => {
      const sel = hoja.selecciones[idx];
      if (!sel?.seleccionada) return;
      if (tabla.cc_id) ccs.add(tabla.cc_id);
    });
    if (ccs.size < 2) {
      return `necesita al menos 2 certificados (tiene ${ccs.size})`;
    }

    const faltantesCols: number[] = [];
    this.filteredTablas.forEach((tabla, idx) => {
      const sel = hoja.selecciones[idx];
      if (!sel?.seleccionada) return;
      if (!sel.columnaReferenciaKey || !sel.columnaErrorKey || !sel.columnaIncertidumbreKey) {
        faltantesCols.push(idx + 1);
      }
      if (hoja.todasTienenRangos && !sel.columnaRangoKey) {
        faltantesCols.push(idx + 1);
      }
    });
    if (faltantesCols.length) {
      return `columnas incompletas en tabla(s) #${Array.from(new Set(faltantesCols)).join(', #')}`;
    }

    const errUnidades = this.verificarUnidadesDeHoja(hoja);
    if (errUnidades) {
      return `Tabla #${errUnidades.tabla}: ${errUnidades.motivo}` +
        (errUnidades.detalle ? ` [${errUnidades.detalle}]` : '');
    }

    if (hoja.todasTienenRangos !== false) {
      const rangos = new Set<string>();
      this.filteredTablas.forEach((tabla, idx) => {
        const sel = hoja.selecciones[idx];
        if (!sel?.seleccionada) return;
        const valor = String(
          this.getValorCelda(tabla, sel.filaRangoSeleccionada, sel.columnaRangoKey) ?? ''
        ).trim();
        if (valor) rangos.add(this.normalizarRango(valor));
      });
      if (rangos.size > 1) {
        return `rangos inconsistentes (${Array.from(rangos).join(', ')})`;
      }
      if (rangos.size === 0) {
        return 'no se pudo determinar el rango';
      }
    }

    const faltantesRef: number[] = [];
    this.filteredTablas.forEach((tabla, idx) => {
      const sel = hoja.selecciones[idx];
      if (!sel?.seleccionada) return;
      const cert = this.getCertificado(tabla);
      const ref = this.obtenerRefValue(tabla, sel, cert);
      if (ref.min === null || ref.max === null) {
        faltantesRef.push(idx + 1);
      }
    });
    if (faltantesRef.length) {
      return `ref_value faltante en tabla(s) #${faltantesRef.join(', #')}`;
    }

    const pts = new Set<string>();
    const tablasSinPt: number[] = [];
    this.filteredTablas.forEach((tabla, idx) => {
      const sel = hoja.selecciones[idx];
      if (!sel?.seleccionada) return;
      const ptRaw = tabla.pt;
      const pt = (ptRaw === null || ptRaw === undefined) ? '' : String(ptRaw).trim();
      if (!pt || pt.toUpperCase() === 'NA' || pt.toUpperCase() === 'N/A') {
        tablasSinPt.push(idx + 1);
      } else {
        pts.add(pt);
      }
    });
    if (tablasSinPt.length) {
      return `tablas sin PT: #${tablasSinPt.join(', #')}`;
    }
    if (pts.size !== 1) {
      return pts.size === 0
        ? 'no se pudo determinar el PT'
        : `PT inconsistentes (${Array.from(pts).join(', ')})`;
    }

    const faltantesIntervalo: number[] = [];
    this.filteredTablas.forEach((tabla, idx) => {
      const sel = hoja.selecciones[idx];
      if (!sel?.seleccionada) return;
      const cert = this.getCertificado(tabla);
      const raw = cert?.calibration_interval;
      const n = Number(raw);
      if (raw == null || raw === '' || !Number.isFinite(n) || n <= 0) {
        faltantesIntervalo.push(idx + 1);
      }
    });
    if (faltantesIntervalo.length) {
      return `certificado sin calibration_interval en tabla(s) #${faltantesIntervalo.join(', #')}`;
    }

    return null;
  }

  private construirDataTablePayloadParaHoja(hoja: ConfigHoja): DataTablePayload {
    const dataTable: DataTableRow[] = [];
    if (!hoja) return { 'Data Table': [] };

    this.filteredTablas.forEach((tabla, idx) => {
      const sel = hoja.selecciones[idx];
      if (!sel?.seleccionada) return;

      const cert = this.getCertificado(tabla);
      const colError = tabla.columns.find(c => c.key === sel.columnaErrorKey);
      const colInc   = tabla.columns.find(c => c.key === sel.columnaIncertidumbreKey);

      const unidadTabla = this.obtenerUnidadPorTabla(tabla, cert);

      const verificacion = this.verificarUnidadesTabla(tabla, sel);
      const unidadColumnas = verificacion.ok ? verificacion.unidad : '';

      const intervalo = this.obtenerIntervaloCalibracion(cert);

      const certificadoId =
        cert?.cc || cert?.certificate_id || tabla.cc_id || '';
      const tableId = tabla.table_id || '';
      const dateCal = cert?.date_cal || cert?.date_cc || (tabla as any).date_cal || '';

      const refInfo = this.obtenerRefValue(tabla, sel, cert);
      const refValue = this.construirRefValueString(refInfo);

      const filasUsadas = this.obtenerFilasUsadas(tabla, sel);
      const rangoStr = hoja.todasTienenRangos !== false
        ? this.getRangoSeleccionado(idx)
        : null;

      const columns = [
        { key: 'error',         label: 'Error',         unit: unidadColumnas },
        { key: 'incertidumbre', label: 'Incertidumbre', unit: unidadColumnas }
      ];

      const rows = filasUsadas.map(row => ({
        error:         colError ? row[colError.key] : null,
        incertidumbre: colInc   ? row[colInc.key]   : null
      }));

      dataTable.push({
        clave_u: ['U1', 'U2', 'U3', 'U4'],
        unit: unidadTabla,
        certificate_id: certificadoId,
        table_id: tableId,
        date_cal: dateCal,
        range: rangoStr,
        ref_value: refValue,
        calibration_interval: intervalo,
        columns,
        rows
      });
    });

    return { 'Data Table': dataTable };
  }

  private obtenerPtUnicoParaHoja(hoja: ConfigHoja): string | null {
    const pts = new Set<string>();
    this.filteredTablas.forEach((tabla, idx) => {
      const sel = hoja.selecciones[idx];
      if (!sel?.seleccionada) return;
      const raw = tabla.pt;
      const pt = (raw === null || raw === undefined) ? '' : String(raw).trim();
      if (pt && pt.toUpperCase() !== 'NA' && pt.toUpperCase() !== 'N/A') {
        pts.add(pt);
      }
    });
    return pts.size === 1 ? Array.from(pts)[0] : null;
  }


  // Utilidades

  private getValorCelda(tabla: ResultTable, filaIndex: number, colKey: string): any {
    if (!tabla || !colKey) return null;
    const row = tabla.rows?.[filaIndex];
    if (!row) return null;
    const val = row[colKey];
    if (val === null || val === undefined || String(val).trim() === '') return null;
    return val;
  }

  private formatearValor(val: any): string {
    if (val === null || val === undefined || String(val).trim() === '') return '—';
    return String(val);
  }

  private refresh(): void {
    this.cdr.markForCheck();
  }
}

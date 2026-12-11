import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import {
  ApiResponse,
  Certificado,
  CertificadoData,
  ResultTable,
} from '../../../models/certificado.models';
import { Router } from '@angular/router';
import { CertService } from '../../../services/database/home/cert.service';
import { FiltroEstado } from '../viewcert/viewcert';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AlertService } from '../../../services/core/alert.service';

interface CampoResumen {
  etiqueta: string;
  valor: string;
  clave: keyof Certificado | 'estado' | 'data';
}

interface OpcionFiltro {
  key: string;
  label: string;
}

@Component({
  selector: 'app-listcert',
  standalone: true,
  imports: [FormsModule, CommonModule],
  templateUrl: './listcert.html',
  styleUrl: './listcert.css',
})
export class Listcert implements OnInit {
  private readonly alert = inject(AlertService);

  // Lista principal
  listaCertificados: Certificado[] = [];

  // Estado
  cargando = false;

  // ── Filtros ──
  textoBusqueda = '';
  filtroEstado: FiltroEstado = 'todos';
  filtroEquipo = '';
  filtroEntidad = '';
  filtroTipoCert = '';
  fechaCalDesde = '';
  fechaCalHasta = '';
  fechaCcDesde = '';
  fechaCcHasta = '';

  // ── Opciones dinámicas ──
  equiposDisponibles: OpcionFiltro[] = [];
  entidadesDisponibles: OpcionFiltro[] = [];
  tiposCertDisponibles: OpcionFiltro[] = [];

  // ── Paginación ──
  pagina = 1;
  tamanoPagina = 25;

  // Expansión
  idExpandido: number | string | null = null;
  certificadoSeleccionado: Certificado | null = null;

  // Modal
  certificadoEdicion: Certificado | null = null;
  jsonEdicionTexto = '';

  private desactivando: Set<string | number> = new Set();

  constructor(
    private certService: CertService,
    private cdr: ChangeDetectorRef,
    private router: Router
  ) {}

  ngOnInit(): void {
    this.obtenerCertificados();
  }

  // ── Navegación ──
  editarCertificado(event: MouseEvent, id: number | string | undefined): void {
    if (!id) return;

    // Si el usuario usó Ctrl/Cmd/Shift, botón central, o clic derecho → dejar comportamiento nativo
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) {
      return;
    }

    // Clic izquierdo normal → navegar con el Router (SPA, sin recarga)
    event.preventDefault();
    this.router.navigate(['/edit-cert', id]);
  }

  administrarCertificado(): void {
    this.router.navigate(['/admin-cert']);
  }

  detalleCertificado(event: MouseEvent, id: number | string | undefined): void {
    if (!id) return;

    if (event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) {
      return;
    }

    event.preventDefault();
    this.router.navigate(['/view-cert', id]);
  }

  // ── Opciones dinámicas ──
  private actualizarOpcionesFiltro(): void {
    const eq = new Set<string>();
    const ent = new Set<string>();
    const tip = new Set<string>();

    for (const c of this.listaCertificados) {
      const e = String(c.equipment_id ?? '').trim();
      if (e) eq.add(e);
      const en = String(c.entity ?? '').trim();
      if (en) ent.add(en);
      const ti = String(c.cert_type ?? '').trim();
      if (ti) tip.add(ti);
    }

    this.equiposDisponibles = Array.from(eq)
      .sort((a, b) => a.localeCompare(b, 'es'))
      .map((k) => ({ key: k, label: k }));

    this.entidadesDisponibles = Array.from(ent)
      .sort((a, b) => a.localeCompare(b, 'es'))
      .map((k) => ({ key: k, label: k }));

    this.tiposCertDisponibles = Array.from(tip)
      .sort((a, b) => a.localeCompare(b, 'es'))
      .map((k) => ({ key: k, label: k }));
  }

  // ── Filtro reactivo ──
  get certificadosFiltrados(): Certificado[] {
    const termino = this.textoBusqueda.toLowerCase().trim();
    const eq = this.filtroEquipo.trim();
    const ent = this.filtroEntidad.trim();
    const tip = this.filtroTipoCert.trim();
    const desdeCal = this.parseFecha(this.fechaCalDesde);
    const hastaCal = this.parseFecha(this.fechaCalHasta);
    const desdeCc = this.parseFecha(this.fechaCcDesde);
    const hastaCc = this.parseFecha(this.fechaCcHasta);

    return this.listaCertificados.filter((cert) => {
      // 1) Estado
      if (this.filtroEstado === 'activos' && !cert.active) return false;
      if (this.filtroEstado === 'inactivos' && cert.active) return false;

      // 2) Selects
      if (eq && String(cert.equipment_id ?? '') !== eq) return false;
      if (ent && String(cert.entity ?? '') !== ent) return false;
      if (tip && String(cert.cert_type ?? '') !== tip) return false;

      // 3) Rango de fechas
      const dCal = this.parseFecha(cert.date_cal);
      const dCc = this.parseFecha(cert.date_cc);
      if (desdeCal && (!dCal || dCal < desdeCal)) return false;
      if (hastaCal && (!dCal || dCal > hastaCal)) return false;
      if (desdeCc && (!dCc || dCc < desdeCc)) return false;
      if (hastaCc && (!dCc || dCc > hastaCc)) return false;

      // 4) Texto
      if (!termino) return true;
      const matchEq = cert.equipment_id
        ? cert.equipment_id.toLowerCase().includes(termino)
        : false;
      const matchId = cert.id
        ? String(cert.id).toLowerCase().includes(termino)
        : false;
      const matchCc = cert.cc ? cert.cc.toLowerCase().includes(termino) : false;
      const matchName = cert.name_equipment
        ? cert.name_equipment.toLowerCase().includes(termino)
        : false;
      const matchEnt = cert.entity
        ? cert.entity.toLowerCase().includes(termino)
        : false;
      const matchTipo = cert.cert_type
        ? cert.cert_type.toLowerCase().includes(termino)
        : false;
      return matchEq || matchId || matchCc || matchName || matchEnt || matchTipo;
    });
  }

  // ── Paginación ──
  get totalPaginas(): number {
    return Math.max(
      1,
      Math.ceil(this.certificadosFiltrados.length / this.tamanoPagina)
    );
  }

  get certificadosPaginados(): Certificado[] {
    const inicio = (this.pagina - 1) * this.tamanoPagina;
    return this.certificadosFiltrados.slice(
      inicio,
      inicio + this.tamanoPagina
    );
  }

  get resumenFiltros(): string {
    const partes: string[] = [];
    if (this.filtroEstado !== 'todos') {
      partes.push(
        this.filtroEstado === 'activos' ? 'activos' : 'inactivos'
      );
    }
    if (this.filtroEquipo) partes.push(`equipo=${this.filtroEquipo}`);
    if (this.filtroEntidad) partes.push(`entidad=${this.filtroEntidad}`);
    if (this.filtroTipoCert) partes.push(`tipo=${this.filtroTipoCert}`);
    if (this.fechaCalDesde || this.fechaCalHasta) {
      partes.push(
        `cal:${this.fechaCalDesde || '…'}→${this.fechaCalHasta || '…'}`
      );
    }
    if (this.fechaCcDesde || this.fechaCcHasta) {
      partes.push(
        `cc:${this.fechaCcDesde || '…'}→${this.fechaCcHasta || '…'}`
      );
    }
    if (this.textoBusqueda.trim()) {
      partes.push(`"${this.textoBusqueda.trim()}"`);
    }
    return partes.join(' · ');
  }

  limpiarFiltros(): void {
    this.textoBusqueda = '';
    this.filtroEstado = 'todos';
    this.filtroEquipo = '';
    this.filtroEntidad = '';
    this.filtroTipoCert = '';
    this.fechaCalDesde = '';
    this.fechaCalHasta = '';
    this.fechaCcDesde = '';
    this.fechaCcHasta = '';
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

  // ── Carga ──
  obtenerCertificados(): void {
    this.cargando = true;
    this.cdr.detectChanges();

    this.certService.obtenerCertificados().subscribe({
      next: (res: ApiResponse<Certificado[]>) => {
        if (res && res.ok && Array.isArray(res.data)) {
          this.listaCertificados = res.data;
        } else if (Array.isArray(res)) {
          this.listaCertificados = res as unknown as Certificado[];
        } else {
          this.listaCertificados = [];
        }

        this.actualizarOpcionesFiltro();
        this.cargando = false;
        this.cdr.detectChanges();

        if (this.listaCertificados.length > 0) {
          this.alert.success(
            `Se cargaron ${this.listaCertificados.length} certificado${
              this.listaCertificados.length === 1 ? '' : 's'
            }.`,
            'Lista actualizada'
          );
        } else {
          this.alert.info(
            'No hay certificados registrados todavía.',
            'Sin datos'
          );
        }
      },
      error: (err: any) => {
        console.error('Error al obtener certificados:', err);
        this.cargando = false;
        this.cdr.detectChanges();
        const msg =
          err.error?.message || 'Error al conectar con la base de datos.';
        this.alert.error(msg, 'Error al cargar certificados');
      },
    });
  }

  // ── Detalle / resumen ──
  toggleDetalle(id: number | string | undefined, cert: Certificado): void {
    if (!id) return;
    if (this.idExpandido === id) {
      this.idExpandido = null;
      this.certificadoSeleccionado = null;
    } else {
      this.idExpandido = id;
      this.certificadoSeleccionado = cert;
    }
  }

  get camposResumen(): CampoResumen[] {
    const c = this.certificadoSeleccionado;
    if (!c) return [];
    return [
      { clave: 'id', etiqueta: 'ID', valor: c.id != null ? String(c.id) : '—' },
      { clave: 'cc', etiqueta: 'Folio (CC)', valor: c.cc || '—' },
      { clave: 'equipment_id', etiqueta: 'ID Equipo', valor: c.equipment_id || '—' },
      { clave: 'name_equipment', etiqueta: 'Nombre Equipo', valor: c.name_equipment || '—' },
      { clave: 'date_cal', etiqueta: 'Fecha Calibración', valor: this.formatearFecha(c.date_cal) },
      { clave: 'date_cc', etiqueta: 'Fecha Emisión', valor: this.formatearFecha(c.date_cc) },
      {
        clave: 'calibration_interval',
        etiqueta: 'Intervalo (meses)',
        valor: c.calibration_interval != null ? String(c.calibration_interval) : '—',
      },
      {
        clave: 'resolution',
        etiqueta: 'Resolución',
        valor: c.resolution != null ? String(c.resolution) : '—',
      },
      { clave: 'entity', etiqueta: 'Entidad', valor: c.entity || '—' },
      { clave: 'cert_type', etiqueta: 'Tipo Certificado', valor: c.cert_type || '—' },
      { clave: 'comments', etiqueta: 'Comentarios', valor: c.comments || '—' },
      { clave: 'estado', etiqueta: 'Estado', valor: c.active ? 'Activo' : 'Inactivo' },
    ];
  }

  get tablasResumen(): ResultTable[] {
    if (!this.certificadoSeleccionado) return [];
    return this.obtenerTablasResultado(
      this.certificadoSeleccionado.data,
      this.certificadoSeleccionado.equipment_id
    );
  }

  get jsonResumen(): string {
    return this.obtenerJsonString(this.certificadoSeleccionado?.data);
  }

  get tieneData(): boolean {
    return !!this.certificadoSeleccionado?.data;
  }

  // ── Procesamiento data → ResultTables ──
  obtenerTablasResultado(
    data?: CertificadoData | Record<string, any>,
    certEquipmentId?: string
  ): ResultTable[] {
    if (!data) return [];
    const certData = data as CertificadoData;
    let tablas = certData['Result Tables'] || [];
    if (certEquipmentId) {
      tablas = tablas.map((tabla: any) => ({
        ...tabla,
        equipment_id: tabla.equipment_id || certEquipmentId,
        comments: tabla.comments || '',
        title: tabla.title || tabla.titulo || '',
        parameter: tabla.parameter || tabla.mesurando || '',
        calibration_equation:
          tabla.calibration_equation || tabla.ecuation_calibration || '',
        columns: tabla.columns || tabla.columnas || [],
        rows: tabla.rows || tabla.filas || [],
      }));
    }
    return tablas;
  }

  obtenerEquipmentIdDeTabla(tabla: ResultTable): string {
    return tabla.equipment_id || this.certificadoSeleccionado?.equipment_id || '';
  }

  // ── Desactivación ──
  async desactivarCertificado(cert: Certificado): Promise<void> {
    if (!cert.active || !cert.id) return;
    if (this.desactivando.has(cert.id)) return;

    const identificador = cert.cc || cert.equipment_id || cert.id;
    const confirmado = await this.alert.confirm(
      `El certificado "${identificador}" se marcará como inactivo. ¿Deseas continuar?`,
      'Confirmar desactivación',
      {
        type: 'warning',
        confirmText: 'Sí, desactivar',
        cancelText: 'Cancelar',
        dismissible: false,
      }
    );
    if (!confirmado) {
      this.alert.info('Desactivación cancelada.', 'Sin cambios');
      return;
    }

    this.desactivando.add(cert.id);
    const estadoAnterior = cert.active;
    cert.active = false;
    this.cdr.detectChanges();

    this.certService.desactivarCertificado(cert.id).subscribe({
      next: () => {
        this.desactivando.delete(cert.id!);
        this.cdr.detectChanges();
        this.alert.success(
          `El certificado "${identificador}" ha sido desactivado con éxito.`,
          'Desactivado'
        );
      },
      error: (err: any) => {
        cert.active = estadoAnterior;
        this.desactivando.delete(cert.id!);
        this.cdr.detectChanges();
        const msg =
          err.error?.message ||
          'No se pudo desactivar el certificado en la base de datos.';
        this.alert.error(msg, 'Error al desactivar');
      },
    });
  }

  // ── Helpers ──
  formatearFecha(fecha?: string): string {
    if (!fecha) return '—';
    const d = new Date(fecha);
    if (isNaN(d.getTime())) return fecha;
    return d.toLocaleDateString('es-MX', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  }

  private parseFecha(valor?: string | null): Date | null {
    if (!valor) return null;
    const d = new Date(valor);
    return isNaN(d.getTime()) ? null : d;
  }

  obtenerJsonString(data: any): string {
    if (!data) return '{}';
    return typeof data === 'string' ? data : JSON.stringify(data, null, 2);
  }

  copiarJsonResumen(): void {
    if (!this.tieneData) return;
    navigator.clipboard.writeText(this.jsonResumen).then(() => {
      this.alert.success('JSON del resumen copiado al portapapeles.');
    });
  }

  // ── Modal edición rápida ──
  abrirModalEdicion(cert: Certificado): void {
    this.certificadoEdicion = { ...cert };
    this.jsonEdicionTexto = cert.data ? JSON.stringify(cert.data, null, 2) : '{}';
  }
  cerrarModalEdicion(): void {
    this.certificadoEdicion = null;
    this.jsonEdicionTexto = '';
  }
  copiarJson(): void {
    if (!this.jsonEdicionTexto) return;
    navigator.clipboard.writeText(this.jsonEdicionTexto).then(() => {
      this.alert.success('JSON copiado al portapapeles.');
    });
  }
}

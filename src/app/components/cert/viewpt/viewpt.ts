import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AlertService } from '../../../services/core/alert.service';
import { PtService } from '../../../services/database/external/pt.service';

// ── Modelos ──
export interface PT {
  id: string;
  description: string;
  type: string;
  project: string;
  deleted: number; // 0 = activo, 1 = eliminado
}

interface OpcionFiltro {
  key: string;
  label: string;
}

interface CampoResumen {
  etiqueta: string;
  valor: string;
  clave: keyof PT | 'estado';
}

export type FiltroEstadoPT = 'todos' | 'activos' | 'eliminados';

@Component({
  selector: 'app-viewpt',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './viewpt.html',
  styleUrl: './viewpt.css',
})
export class Viewpt implements OnInit {
  private readonly alert = inject(AlertService);

  // Lista principal
  listaPTs: PT[] = [];

  // Estado
  cargando = false;

  // ── Filtros ──
  textoBusqueda = '';
  filtroEstado: FiltroEstadoPT = 'todos';
  filtroTipo = '';
  filtroProyecto = '';

  // ── Opciones dinámicas ──
  tiposDisponibles: OpcionFiltro[] = [];
  proyectosDisponibles: OpcionFiltro[] = [];

  // ── Paginación ──
  pagina = 1;
  tamanoPagina = 25;

  // Expansión
  idExpandido: string | null = null;
  ptSeleccionado: PT | null = null;

  constructor(
    private ptService: PtService,
    private cdr: ChangeDetectorRef,
    private router: Router
  ) {}

  ngOnInit(): void {
    this.obtenerPTs();
  }

  // ── Navegación ──
  verDetallePT(event: MouseEvent, id: string | undefined): void {
    if (!id) return;

    if (event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) {
      return;
    }

    event.preventDefault();
    this.router.navigate(['/view-pt', id]);
  }

  // ── Opciones dinámicas ──
  private actualizarOpcionesFiltro(): void {
    const tipos = new Set<string>();
    const proyectos = new Set<string>();

    for (const pt of this.listaPTs) {
      const t = String(pt.type ?? '').trim();
      if (t) tipos.add(t);
      const p = String(pt.project ?? '').trim();
      if (p) proyectos.add(p);
    }

    this.tiposDisponibles = Array.from(tipos)
      .sort((a, b) => a.localeCompare(b, 'es'))
      .map((k) => ({ key: k, label: k }));

    this.proyectosDisponibles = Array.from(proyectos)
      .sort((a, b) => a.localeCompare(b, 'es'))
      .map((k) => ({ key: k, label: k }));
  }

  // ── Filtro reactivo ──
  get ptsFiltrados(): PT[] {
    const termino = this.textoBusqueda.toLowerCase().trim();
    const tipo = this.filtroTipo.trim();
    const proyecto = this.filtroProyecto.trim();

    return this.listaPTs.filter((pt) => {
      // 1) Estado (deleted: 0 = activo, 1 = eliminado)
      if (this.filtroEstado === 'activos' && pt.deleted !== 0) return false;
      if (this.filtroEstado === 'eliminados' && pt.deleted === 0) return false;

      // 2) Selects
      if (tipo && String(pt.type ?? '') !== tipo) return false;
      if (proyecto && String(pt.project ?? '') !== proyecto) return false;

      // 3) Texto
      if (!termino) return true;
      const matchId = pt.id ? pt.id.toLowerCase().includes(termino) : false;
      const matchDesc = pt.description
        ? pt.description.toLowerCase().includes(termino)
        : false;
      const matchTipo = pt.type
        ? pt.type.toLowerCase().includes(termino)
        : false;
      const matchProyecto = pt.project
        ? pt.project.toLowerCase().includes(termino)
        : false;
      return matchId || matchDesc || matchTipo || matchProyecto;
    });
  }

  // ── Paginación ──
  get totalPaginas(): number {
    return Math.max(
      1,
      Math.ceil(this.ptsFiltrados.length / this.tamanoPagina)
    );
  }

  get ptsPaginados(): PT[] {
    const inicio = (this.pagina - 1) * this.tamanoPagina;
    return this.ptsFiltrados.slice(inicio, inicio + this.tamanoPagina);
  }

  get resumenFiltros(): string {
    const partes: string[] = [];
    if (this.filtroEstado !== 'todos') {
      partes.push(this.filtroEstado === 'activos' ? 'activos' : 'eliminados');
    }
    if (this.filtroTipo) partes.push(`tipo=${this.filtroTipo}`);
    if (this.filtroProyecto) partes.push(`proyecto=${this.filtroProyecto}`);
    if (this.textoBusqueda.trim()) {
      partes.push(`"${this.textoBusqueda.trim()}"`);
    }
    return partes.join(' · ');
  }

  limpiarFiltros(): void {
    this.textoBusqueda = '';
    this.filtroEstado = 'todos';
    this.filtroTipo = '';
    this.filtroProyecto = '';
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

  // ── Carga de datos ──
  obtenerPTs(): void {
    this.cargando = true;
    this.cdr.detectChanges();

    this.ptService.obtenerPt().subscribe({
      next: (data: any[]) => {
        this.listaPTs = Array.isArray(data) ? (data as PT[]) : [];
        this.actualizarOpcionesFiltro();
        this.cargando = false;
        this.cdr.detectChanges();

        if (this.listaPTs.length > 0) {
          this.alert.success(
            `Se cargaron ${this.listaPTs.length} PT${
              this.listaPTs.length === 1 ? '' : 's'
            }.`,
            'Lista actualizada'
          );
        } else {
          this.alert.info('No hay PTs registrados todavía.', 'Sin datos');
        }
      },
      error: (err: any) => {
        console.error('Error al obtener PTs:', err);
        this.cargando = false;
        this.cdr.detectChanges();
        const msg =
          err?.error?.message || 'Error al conectar con la base de datos.';
        this.alert.error(msg, 'Error al cargar PTs');
      },
    });
  }

  // ── Detalle / resumen ──
  toggleDetalle(id: string | undefined, pt: PT): void {
    if (!id) return;
    if (this.idExpandido === id) {
      this.idExpandido = null;
      this.ptSeleccionado = null;
    } else {
      this.idExpandido = id;
      this.ptSeleccionado = pt;
    }
  }

  get camposResumen(): CampoResumen[] {
    const p = this.ptSeleccionado;
    if (!p) return [];
    return [
      { clave: 'id', etiqueta: 'ID', valor: p.id || '—' },
      { clave: 'description', etiqueta: 'Descripción', valor: p.description || '—' },
      { clave: 'type', etiqueta: 'Tipo', valor: p.type || '—' },
      { clave: 'project', etiqueta: 'Proyecto', valor: p.project || '—' },
      {
        clave: 'estado',
        etiqueta: 'Estado',
        valor: p.deleted === 0 ? 'Activo' : 'Eliminado',
      },
    ];
  }
}

import { Component, signal, OnInit, ChangeDetectorRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  EquipmentService,
  PatronCatalogoItem,
} from '../../../../app/services/database/external/equipment.service';
import { PtService } from '../../../services/database/external/pt.service';
import { CertService } from '../../../services/database/home/cert.service';


@Component({
  imports: [CommonModule],
  selector: 'app-viewdata',
  styleUrl: './viewdata.css',
  templateUrl: './viewdata.html',
})
export class Viewdata implements OnInit {

  private readonly equipmentService = inject(EquipmentService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly pt = inject(PtService);
  private readonly cert = inject(CertService);

  // Signal para exponer el catálogo al template (opcional, para depurar)
  readonly patrones = signal<PatronCatalogoItem[]>([]);
  readonly resolutions = signal<any>([]);
  readonly procedimientos = signal<any>([]);
  readonly cargando = signal<boolean>(false);
  readonly error = signal<string | null>(null);

  ngOnInit(): void {
    //this.cargarCatalogoPatrones();
    //this.cargarPt();
    this.mostrarResolution();
  }

  private mostrarResolution():void{
    const equipmentId = '810-0000+620-0000';
    this.cert.obtenerResoluciones(equipmentId).subscribe({
      next: (res) =>{
        console.log(`Resoluciones del ${equipmentId}: `,res);
        this.resolutions.set(res);
      },
      error: (error) => {
        console.log('No se pudieron cargar las resoluciones', error)
      }
    });
  }

  private cargarPt():void{
    this.pt.obtenerPt().subscribe({
      next: (res)=>{
        console.log(res);
        this.procedimientos.set(res);
      },
      error:(error) => {
        console.log('No se puedieron cargar los procedimientos Tecnicos ',error);
      }
    })
  }

  private cargarCatalogoPatrones(): void {
    this.cargando.set(true);
    this.error.set(null);

    this.equipmentService.getCatalogoPatrones().subscribe({
      next: (items) => {
        this.patrones.set(items);
        this.cargando.set(false);

        // 🔎 Volcado completo en consola
        console.log('===== Catálogo de patrones =====');
        console.log('Total:', items.length);
        console.log('Objeto completo:', items);
        console.table(items.map(p => ({
          id: p.id,
          name: p.name,
          pts: p.pts.join(', '),
          calibration_date: p.calibration_date ?? '',
          months_calibration: p.months_calibration ?? '',
          next_calibration: p.next_calibration ?? '',
        })));

        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error('Error al cargar catálogo de patrones:', err);
        this.error.set(err?.message ?? 'Error desconocido');
        this.cargando.set(false);
        this.cdr.detectChanges();
      },
    });
  }
}

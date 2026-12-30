import { Component, inject, OnInit, signal } from '@angular/core';
import { IncertidumbreService } from '../../../../services/database/home/incertidumbre.service';
import { JsonPipe } from '@angular/common';
import { AlertService } from '../../../../services/core/alert.service';
import {
  Uncertainty,
  CreateUncertaintyDto,
  UpdateUncertaintyDto,
  ApiResponse,
  ApiListResponse,
  ApiErrorResponse
} from '../../../../models/incertidumbre.model';

@Component({
  imports: [JsonPipe],
  selector: 'app-tomadatosspec',
  styleUrl: './tomadatosspec.css',
  templateUrl: './tomadatosspec.html',
})
export class Tomadatosspec implements OnInit {

  //Service inject
  private readonly incertidumbres = inject(IncertidumbreService);
  private readonly alert = inject(AlertService);
  private readonly DOF = 100;

  //Variables a usar
  listaIncertidumbres = signal<any>([]);

  ngOnInit(): void {
    this.cargarInc();
  }

  cargarInc(): void {
    this.incertidumbres.listar().subscribe({
      next: (res) => {
        console.log('Lista de incertidumbres: ', res?.data);

        if (!res?.ok || !Array.isArray(res.data)) {
          this.listaIncertidumbres.set([]);
          this.alert.warning(
            'No se pudo interpretar la respuesta del servidor al cargar las incertidumbres.',
            'Respuesta inválida'
          );
          return;
        }

        const filtradas = res.data.filter((item) => {
          const exp = (item as Uncertainty & { experimentation?: number | string | null })
            .experimentation;
          return exp !== null && exp !== undefined && Number(exp) === 0;
        });

        this.listaIncertidumbres.set(filtradas);

        if (filtradas.length === 0) {
          this.alert.warning(
            'No hay incertidumbres con experimentation igual a 0.',
            'Sin resultados'
          );
        }
      },
      error: (error) => {
        console.log('No se pudieron cargar las incertidumbres', error);
        this.listaIncertidumbres.set([]);
        this.alert.error(
          'Ocurrió un error al cargar las incertidumbres desde el servidor.',
          'Error de carga'
        );
      }
    });
  }

}

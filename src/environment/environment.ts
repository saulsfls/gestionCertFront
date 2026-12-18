import { isPlatformBrowser } from '@angular/common';
import { Inject, Injectable, PLATFORM_ID, isDevMode } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class Global {
  constructor(@Inject(PLATFORM_ID) private platformId: Object) {}

  get URLCalibraciones(): string {
    // Si se ejecuta en el servidor (SSR)
    if (!isPlatformBrowser(this.platformId)) {
      return 'http://26.187.160.72:81/calibraciones/api/';
    }
    // Comportamiento normal en producción
    return window.location.host.includes('192.168.1')
      ? 'http://192.168.1.201:81/calibraciones/api/'
      : 'http://26.187.160.72:81/calibraciones/api/';
  }
}
//Se crean las rutas exportables de cada uno de los sistemas ivolucrados en en el funcionamiento
//Estas url se inyetan en los servicios correspondientes
const baseUrl = 'http://192.168.1.187:3000/api';
const iaBaseUrl = 'http://192.168.1.206:3000/api';

export const environment = {
  production: false,
  //Entre parentesis se encuentra el nombre real de la tabla en la base de datos
  // Rutas de Certificados (certificates)
    apiCertificados: `${baseUrl}`,
  // Rutas del amacenamiento del CMC (obsoleto)
    apiCmc: `${baseUrl}/cmc-data`,
  //Rutas de informacion, incertidumbres (uncertainties) y catalogo de titulos y unidades (catalog_units_titles)
    apiInc: `${baseUrl}/inc-data`,
    apiCatalogo: `${baseUrl}/catalogo`,
  // Rutas de las hojas de datos (data-sheet), calculo de incertidumbres (cal_uncertainty), tabla puente (cal_data_sheet) entre hoja de datos(data_sheet) y calculo de incertidumbre (cal_uncertainty)
    apiHojaDatos: `${baseUrl}/data-sheet`,
    apiIncCal: `${baseUrl}/inc-cal`,
    apiCalDataSheet: `${baseUrl}/cal-data-sheet`,
  // Rutas de validacion y almacenamiento del presupuesto (budget)
    apiPresupuesto: `${baseUrl}/presupuesto`,
    apiCalIncPresupuesto: `${baseUrl}/cal-inc-presupuesto`,
  // Rutas del server procesamiento con IA
    apiImagen: `${iaBaseUrl}/tablas`,
};

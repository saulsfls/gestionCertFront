import { isPlatformBrowser } from '@angular/common';
import { Inject, Injectable, PLATFORM_ID } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class Global {
  // Bandera: true = LAN (192.168.1.201), false = externa/producción
  private useLanUrl = false;

  private readonly lanUrl = 'http://192.168.1.201:81/calibraciones/api/'; //Url Local = true
  private readonly prodUrl = 'http://26.187.160.72:81/calibraciones/api/'; //Url Externa = false

  constructor(@Inject(PLATFORM_ID) private platformId: Object) {}

  setUseLanUrl(value: boolean): void {
    this.useLanUrl = value;
  }

  get URLCalibraciones(): string {
    if (!isPlatformBrowser(this.platformId)) {
      return this.prodUrl;
    }


    return this.useLanUrl ? this.lanUrl : this.prodUrl;
  }
}
//Se crean las rutas exportables de cada uno de los sistemas ivolucrados en en el funcionamiento
//Estas url se inyetan en los servicios correspondientes
const baseUrl = 'http://192.168.1.220:3000/api';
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
    apiCalIncPresupuesto: `${baseUrl}/cal-inc-p0resupuesto`,

  // Rutas del server procesamiento con IA
    apiImagen: `${iaBaseUrl}/tablas`,
};

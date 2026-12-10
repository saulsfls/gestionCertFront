import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, forkJoin, map, shareReplay } from 'rxjs';
import { Global } from '../../../../environment/environment';

export interface EquipoMin {
  name: string;
  idequipment: string;
  months?: number;
  last_calibration?: string;
  next_calibration?: string;
}

export interface PatronCruzado {
  id: string;
  name: string;
  pt?: string;
  calibration_date?: string;
  months_calibration?: number;
  software_version?: string;
  deleted?: number | boolean;
  [key: string]: any;
}


export interface PatronCatalogoItem {
  id: string;
  name: string;
  pts: string[];
  calibration_date?: string;
  months_calibration?: number;
  next_calibration?: string;

}

@Injectable({ providedIn: 'root' })
export class EquipmentService {
  private patronesRaw$?: Observable<any[]>;
  private equiposRaw$?: Observable<any[]>;
  private catalogoPatrones$?: Observable<PatronCatalogoItem[]>;

  constructor(private http: HttpClient, private global: Global) {}

  /**
   * Obtiene los patrones de calibración SIN tratamiento de datos.
   * Devuelve exactamente lo que retorna el endpoint post.php.
   */
  getPatronesRaw(): Observable<any[]> {
    return (this.patronesRaw$ ??= this.getTabla(
      'calibraciones',
      'patron'
    ).pipe(shareReplay(1)));
  }

  /**
   * Obtiene el catálogo de equipos (equipment_catalog) SIN tratamiento de datos.
   * Devuelve exactamente lo que retorna el endpoint post.php,
   * sin mapear a EquipoMin ni recortar strings.
   */
  getEquipmentCatalogRaw(): Observable<any[]> {
    return (this.equiposRaw$ ??= this.getTabla(
      'hvtest2',
      'equipment_catalog'
    ).pipe(shareReplay(1)));
  }

  /**
   * Obtiene los patrones (delegando en el método raw cacheado).
   */
  getDatosPatron(): Observable<any[]> {
    return this.getPatronesRaw();
  }

  /**
   * Obtiene el catálogo de equipos mapeado a `EquipoMin`.
   */
  getDatosEquipos(): Observable<EquipoMin[]> {
    return this.getEquipmentCatalogRaw().pipe(
      map((equipos: any[]) =>
        equipos.map((e) => ({
          name: String(e.name ?? '').trim(),
          idequipment: String(e.idequipment ?? '').trim(),
          months: e.months != null ? Number(e.months) : undefined,
        }))
      )
    );
  }

  /**
   * Cruza patrones con equipos para obtener los patrones cruzados.
   */
  getPatronesCruzados(): Observable<PatronCruzado[]> {
    return forkJoin({
      patrones: this.getDatosPatron(),
      equipos: this.getDatosEquipos(),
    }).pipe(
      map(({ patrones, equipos }) => this.cruzarPatronesEquipos(patrones, equipos)),
      shareReplay(1),
    );
  }


  getCatalogoPatrones(): Observable<PatronCatalogoItem[]> {
    return (this.catalogoPatrones$ ??= this.getPatronesCruzados().pipe(
      map((patronesCruzados) => this.construirCatalogoPatrones(patronesCruzados)),
      shareReplay(1),
    ));
  }

  /**
   * Agrupa los patrones cruzados por `id`, acumulando sus PTs.
   * Devuelve un arreglo `PatronCatalogoItem[]` ordenado por `name`.
   */
  private construirCatalogoPatrones(
    patronesCruzados: PatronCruzado[],
  ): PatronCatalogoItem[] {
    const mapa = new Map<string, PatronCatalogoItem>();

    for (const p of patronesCruzados) {
      const id = String(p.id ?? '').trim();
      if (!id) continue;

      if (!mapa.has(id)) {
        mapa.set(id, {
          id,
          name: String(p.name ?? '').trim() || id,
          pts: [],
          calibration_date: p.calibration_date,
          months_calibration: p.months_calibration,
          next_calibration: (p as any).next_calibration,
        });
      }

      const item = mapa.get(id)!;

      // Fallbacks por si el primer registro no los trae
      if (!item.calibration_date && p.calibration_date) {
        item.calibration_date = p.calibration_date;
      }
      if (item.months_calibration == null && p.months_calibration != null) {
        item.months_calibration = p.months_calibration;
      }
      if (!item.next_calibration && (p as any).next_calibration) {
        item.next_calibration = (p as any).next_calibration;
      }

      // Acumular PT (deduplicado)
      if (p.pt) {
        const pt = String(p.pt).trim();
        if (pt && !item.pts.includes(pt)) item.pts.push(pt);
      }
    }

    return Array.from(mapa.values())
      .map((item) => ({
        ...item,
        pts: item.pts.slice().sort((a, b) => a.localeCompare(b, 'es')),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }

  /**
   * Dado un array de patrones crudos y un array de equipos,
   * reconstruye el `name` de cada patrón sustituyendo los `idequipment`
   * por sus nombres legibles.
   */
  cruzarPatronesEquipos(
    patrones: any[],
    equipos: EquipoMin[]
  ): PatronCruzado[] {
    // Índice por idequipment
    const infoPorIdeq = new Map<string, EquipoMin>();
    for (const e of equipos) {
      if (e.idequipment) infoPorIdeq.set(e.idequipment, e);
    }

    return patrones.map((p: any) => {
      const idCompuesto = String(p.name ?? '').trim();
      const partes = idCompuesto
        .split('+')
        .map((s) => s.trim())
        .filter(Boolean);

      const nombres: string[] = [];
      let months: number | undefined;
      let lastCal: string | undefined;
      let nextCal: string | undefined;

      for (const parte of partes) {
        const eq = infoPorIdeq.get(parte);
        nombres.push(eq?.name ?? parte);

        // Tomar el primer `months` definido entre los equipos del patrón
        if (months === undefined && eq?.months != null && Number.isFinite(eq.months)) {
          months = eq.months;
        }
        if (lastCal === undefined && eq?.last_calibration) lastCal = eq.last_calibration;
        if (nextCal === undefined && eq?.next_calibration) nextCal = eq.next_calibration;
      }

      const { id: _oldId, name: _oldName, months_calibration: _oldMonths, calibration_date: _oldCal, ...resto } = p;

      return {
        id: idCompuesto,
        name: nombres.join('+'),
        // Ahora vienen del equipment_catalog
        months_calibration: months,
        calibration_date: lastCal,
        next_calibration: nextCal,
        ...resto,
      } as PatronCruzado;
    });
  }

  private getTabla(bd: string, table: string): Observable<any[]> {
    const req = { bd, action: 'get', table, opts: {} };
    console.log(req);
    return this.http
      .post<any>(`${this.global.URLCalibraciones}post.php`, req)
      .pipe(map((res) => res?.result ?? []));
  }
}

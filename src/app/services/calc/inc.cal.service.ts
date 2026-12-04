import { Service } from '@angular/core';
import { RStatsUtils } from '../../models/r.stats.util';
import {
  DerivaInput,
  RepetibilidadInput,
  ReproducibilidadInput,
  EstabilidadInput,
  ReferenciaInput,
  SesgoInput,
  UncertaintyOutput,
} from '../../models/inc.cal.models';

const DOF_INF = 1e100;

@Service()
export class IncCalService {
  private readonly stats = RStatsUtils;

  // 1. DERIVA — JCGM 100:2008
  calcularDeriva(input: DerivaInput): UncertaintyOutput {
    const { errores, tiempoIntermedio, intervaloCalibracion } = input;

    if (errores.length !== tiempoIntermedio.length + 1) {
      throw new Error(
        'errores debe tener exactamente (tiempoIntermedio.length + 1) elementos'
      );
    }
    if (tiempoIntermedio.some(t => t <= 0)) {
      throw new Error('Los tiempos intermedios deben ser positivos');
    }
    if (intervaloCalibracion <= 0) {
      throw new Error('El intervalo de calibración debe ser positivo');
    }

    const derivaIndividual = this.stats
      .diff(errores)
      .map((d, i) => Math.abs(d) / tiempoIntermedio[i]);

    const uncertainty =
      this.stats.mean(derivaIndividual) *
      intervaloCalibracion *
      (365 / 12);

    return { uncertainty, dof: DOF_INF };
  }

  // 2. REPETIBILIDAD — ISO 5725-3 & NIST/SEMATECH
  calcularRepetibilidad(input: RepetibilidadInput): UncertaintyOutput {
    const { porcentaje = true, referencia } = input;

    const columnas = this.normalizarColumnas(input);

    if (columnas.length < 2) {
      throw new Error('Se requieren al menos 2 operadores (columnas)');
    }

    if (porcentaje) {
      if (referencia == null) {
        throw new Error('referencia es obligatoria cuando porcentaje=true');
      }
      if (referencia === 0) {
        throw new Error('referencia no puede ser 0');
      }
    }

    const colsProc = porcentaje
      ? columnas.map(col =>
          col.map(x => ((x - referencia!) / referencia!) * 100)
        )
      : columnas;

    // Pooled SD respetando el n individual de cada columna.
    let sumaPonderada = 0;
    let sumaDof = 0;

    for (const col of colsProc) {
      const n = col.length;
      if (n < 2) continue;

      const media = this.stats.mean(col);
      const varianza =
        col.reduce((acc, x) => acc + (x - media) ** 2, 0) / (n - 1);
      const dof = n - 1;

      sumaPonderada += varianza * dof;
      sumaDof += dof;
    }

    if (sumaDof === 0) {
      throw new Error(
        'Cada columna necesita al menos 2 valores para calcular repetibilidad'
      );
    }

    const varianzaPonderada = sumaPonderada / sumaDof;
    const uncertainty = Math.sqrt(varianzaPonderada);
    const dof = sumaDof;

    return { uncertainty, dof };
  }

  // 3. REPRODUCIBILIDAD — ISO 5725-3 & NIST/SEMATECH
  calcularReproducibilidad(input: ReproducibilidadInput): UncertaintyOutput {
    const { porcentaje = true, referencia } = input;

    const columnas = this.normalizarColumnas(input);

    if (columnas.length < 2) {
      throw new Error('Se requieren al menos 2 operadores (columnas)');
    }

    if (porcentaje) {
      if (referencia == null) {
        throw new Error('referencia es obligatoria cuando porcentaje=true');
      }
      if (referencia === 0) {
        throw new Error('referencia no puede ser 0');
      }
    }

    const colsProc = porcentaje
      ? columnas.map(col =>
          col.map(x => ((x - referencia!) / referencia!) * 100)
        )
      : columnas;

    // Cada columna con al menos 1 valor aporta su media.
    const medias: number[] = [];
    for (const col of colsProc) {
      if (col.length < 1) continue;
      medias.push(this.stats.mean(col));
    }

    if (medias.length < 2) {
      throw new Error(
        'Se requieren al menos 2 columnas con datos para reproducibilidad'
      );
    }

    const mediaGlobal = this.stats.mean(medias);
    const varianzaMedias =
      medias.reduce((acc, m) => acc + (m - mediaGlobal) ** 2, 0) /
      (medias.length - 1);

    const uncertainty = Math.sqrt(varianzaMedias);
    const dof = medias.length - 1;

    return { uncertainty, dof };
  }

  // 4. ESTABILIDAD — JCGM 100:2008 §4.3.3, §4.3.4
  calcularEstabilidad(input: EstabilidadInput): UncertaintyOutput {
    const { errores } = input;
    if (!errores || errores.length < 2) {
      throw new Error('Se requieren al menos 2 errores para estimar estabilidad');
    }
    const uncertainty = Math.sqrt(this.stats.variance(errores));
    return { uncertainty, dof: DOF_INF };
  }

  // 5. SESGO — JCGM 100:2008
  calcularSesgo(input: SesgoInput): UncertaintyOutput {
    const { medidas, referencia, porcentaje = false } = input;

    if (!medidas || medidas.length === 0) {
      throw new Error('medidas no puede estar vacío');
    }

    let uncertainty: number;
    if (porcentaje) {
      uncertainty = Math.abs(this.stats.mean(medidas));
    } else {
      if (!referencia) {
        throw new Error('referencia es obligatoria cuando porcentaje=false');
      }
      if (referencia.length !== medidas.length) {
        throw new Error('medidas y referencia deben tener la misma longitud');
      }
      const diffs = medidas.map((m, i) => m - referencia[i]);
      uncertainty = Math.abs(this.stats.mean(diffs));
    }

    return { uncertainty, dof: DOF_INF };
  }

  // 6. INCERTIDUMBRE ESTÁNDAR DE LA REFERENCIA
  calcularReferencia(input: ReferenciaInput): UncertaintyOutput {
    const { incertidumbres } = input;
    if (!incertidumbres || incertidumbres.length === 0) {
      throw new Error('incertidumbres no puede estar vacío');
    }
    const uncertainty = incertidumbres[incertidumbres.length - 1] / 2;
    return { uncertainty, dof: DOF_INF };
  }

  // ── HELPERS PRIVADOS ──

  /**
   * Normaliza la entrada a un arreglo de columnas independientes.
   *
   * Acepta dos formatos:
   *  - `columnas: number[][]` → ya viene como [col][fila] con n libre por columna.
   *  - `datos: number[][]`    → formato legacy [fila][col]; se transpone y se
   *                              descartan celdas nulas o no numéricas.
   *
   * En ambos casos se eliminan NaN/Infinity por columna para que el cálculo
   * no se contamine con celdas vacías.
   */
  private normalizarColumnas(input: {
    datos?: number[][];
    columnas?: number[][];
  }): number[][] {
    if (input.columnas && input.columnas.length) {
      return input.columnas.map(col =>
        (col ?? []).filter(v => Number.isFinite(v))
      );
    }

    if (input.datos && input.datos.length) {
      const filas = input.datos;
      const ncols = Math.max(0, ...filas.map(f => f?.length ?? 0));
      const cols: number[][] = Array.from({ length: ncols }, () => []);
      for (const fila of filas) {
        for (let c = 0; c < ncols; c++) {
          const v = fila?.[c];
          if (Number.isFinite(v)) cols[c].push(v as number);
        }
      }
      return cols;
    }

    throw new Error('Debes proporcionar datos[][] o columnas[][]');
  }
}

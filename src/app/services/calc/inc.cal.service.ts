import { Injectable } from '@angular/core';
import { RStatsUtils } from '../../models/r.stats.util';
import {
  DerivaInput,
  RepetibilidadInput,
  ReproducibilidadInput,
  EstabilidadInput,
  ReferenciaInput,
  SesgoInput,
  UncertaintyOutput,
  ResolucionInput,
  CombinadaInput,
  CombinadaOutput
} from '../../models/inc.cal.models';


const DOF_INF = 1e100; //Definicion de grados infinitos
const DOF = 100; // Grados de libertad definidos

@Injectable({ providedIn: 'root' })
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

    const uncertainty = this.stats.weightedMean(derivaIndividual,tiempoIntermedio) * intervaloCalibracion / Math.sqrt(3);

    return { uncertainty, dof: DOF };
  }

  // 2. REPETIBILIDAD — ISO 5725-3 & NIST/SEMATECH (portado de R)
  calcularRepetibilidad(input: RepetibilidadInput): UncertaintyOutput {
    const columnas = this.limpiarColumnas(input.erroresPorOperador);

    let sumaPonderada = 0;
    let sumaDof = 0;

    for (const col of columnas) {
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
        'Cada operador necesita al menos 2 errores válidos para calcular repetibilidad'
      );
    }

    return {
      uncertainty: Math.sqrt(sumaPonderada / sumaDof),
      dof: sumaDof,
    };
  }

  // 3. REPRODUCIBILIDAD — ISO 5725-3 & NIST/SEMATECH (portado de R)
  calcularReproducibilidad(input: ReproducibilidadInput): UncertaintyOutput {
    const columnas = this.limpiarColumnas(input.erroresPorOperador);

    const medias: number[] = [];
    for (const col of columnas) {
      if (col.length < 1) continue;
      medias.push(this.stats.mean(col));
    }

    if (medias.length < 2) {
      throw new Error(
        'Se requieren al menos 2 operadores con datos para reproducibilidad'
      );
    }

    const mediaGlobal = this.stats.mean(medias);
    const varianzaMedias =
      medias.reduce((acc, m) => acc + (m - mediaGlobal) ** 2, 0) /
      (medias.length - 1);

    return {
      uncertainty: Math.sqrt(varianzaMedias),
      dof: medias.length - 1,
    };
  }

  // Equivalente al lapply(x[!is.na(x)]) del R
  private limpiarColumnas(columnas: number[][] | undefined): number[][] {
    if (!columnas?.length) {
      throw new Error('erroresPorOperador no puede estar vacío');
    }
    return columnas.map(col => (col ?? []).filter(v => Number.isFinite(v)));
  }

  // 4. ESTABILIDAD — JCGM 100:2008 §4.3.3, §4.3.4
  calcularEstabilidad(input: EstabilidadInput): UncertaintyOutput {
    const { errores } = input;
    console.log('[IncCalService.calcularEstabilidad] Entrada:', {
      n: errores?.length ?? 0,
      errores,
    });

    if (!errores || errores.length < 2) {
      throw new Error('Se requieren al menos 2 errores para estimar estabilidad');
    }

    const media = RStatsUtils.mean(errores);
    const varianza = this.stats.variance(errores);
    const uncertainty = Math.sqrt(varianza);

    console.log('[IncCalService.calcularEstabilidad] Resultado:', {
      media,
      varianza,
      uncertainty,
      dof: DOF,
    });

    return { uncertainty, dof: DOF };
  }

  // 5. SESGO — JCGM 100:2008
  calcularSesgo(input: SesgoInput): UncertaintyOutput {
    const { medidas, referencia, porcentaje = false } = input;

    if (!medidas || medidas.length === 0) {
      throw new Error('medidas no puede estar vacío');
    }

    let uncertainty: number;
    if (porcentaje) {
      const absMedidas = medidas.map((v) => Math.abs(v));
      uncertainty = this.stats.mean(absMedidas);
    } else {
      if (!referencia) {
        throw new Error('referencia es obligatoria cuando porcentaje=false');
      }
      if (referencia.length !== medidas.length) {
        throw new Error('medidas y referencia deben tener la misma longitud');
      }
      const diffs = medidas.map((m, i) => m - referencia[i]);
      const absdiffs = diffs.map((v) => Math.abs(v));
      uncertainty = this.stats.mean(absdiffs);
    }

    return { uncertainty, dof: DOF };
  }

  // 6. INCERTIDUMBRE ESTÁNDAR DE LA REFERENCIA
  calcularReferencia(input: ReferenciaInput): UncertaintyOutput {
    const { incertidumbres } = input;
    if (!incertidumbres || incertidumbres.length === 0) {
      throw new Error('incertidumbres no puede estar vacío');
    }
    const uncertainty = incertidumbres[incertidumbres.length - 1] / 2;
    return { uncertainty, dof: DOF };
  }

  calcularAnova(
    dut: Record<string, number[]>,
    ref: Record<string, number[]>,
    porcentaje: boolean,
    tipo: 'repetibilidad' | 'reproducibilidad'
  ): UncertaintyOutput {
    const operadores = Object.keys(dut);
    if (operadores.length === 0) {
      throw new Error('dut no puede estar vacío');
    }
    if (operadores.length !== Object.keys(ref).length) {
      throw new Error('dut y ref deben tener los mismos operadores');
    }
    for (const op of operadores) {
      if (!Array.isArray(dut[op]) || !Array.isArray(ref[op])) {
        throw new Error(`Los datos del operador "${op}" deben ser arreglos`);
      }
      if (dut[op].length !== ref[op].length) {
        throw new Error(
          `Para el operador "${op}", dut y ref deben tener la misma longitud`
        );
      }
    }

    // Limpieza pareada (equivalente a lapply(x[!is.na(x)]) pero preservando pares)
    const dutLimpio: Record<string, number[]> = {};
    const refLimpio: Record<string, number[]> = {};
    for (const op of operadores) {
      const dFiltrado: number[] = [];
      const rFiltrado: number[] = [];
      for (let i = 0; i < dut[op].length; i++) {
        const d = dut[op][i];
        const r = ref[op][i];
        if (Number.isFinite(d) && Number.isFinite(r)) {
          dFiltrado.push(d);
          rFiltrado.push(r);
        }
      }
      dutLimpio[op] = dFiltrado;
      refLimpio[op] = rFiltrado;
    }

    // Errores por operador según el tipo seleccionado
    const errores: Record<string, number[]> = {};
    for (const op of operadores) {
      const d = dutLimpio[op];
      const r = refLimpio[op];
      if (porcentaje) {
        errores[op] = d.map((dv, i) => {
          const rv = r[i];
          return rv === 0 ? NaN : (100 * (dv - rv)) / Math.abs(rv);
        });
      } else {
        errores[op] = d.map((dv, i) => dv - r[i]);
      }
    }

    const ops = Object.keys(errores);
    const columnas = ops.map(op => errores[op].filter(v => Number.isFinite(v)));

    const n = columnas.map(c => c.length);
    const k = columnas.length;
    const N = n.reduce((a, b) => a + b, 0);

    if (N === 0) {
      throw new Error('No hay medidas válidas para calcular ANOVA');
    }
    if (k < 2) {
      throw new Error('Se requieren al menos 2 operadores para ANOVA');
    }

    // n0 = (1/(k-1)) * (N - sum(n^2)/N)
    const sumaN2 = n.reduce((acc, ni) => acc + ni * ni, 0);
    const n0 = (1 / (k - 1)) * (N - sumaN2 / N);

    if (n0 <= 0) {
      throw new Error(
        'n0 resultó no positivo; revisa la distribución de medidas por operador'
      );
    }

    // Varianzas y dof por operador
    const varianzas = columnas.map(col => {
      const m = this.stats.mean(col);
      const dof = col.length - 1;
      if (dof <= 0) return { varianza: NaN, dof: 0 };
      const varianza =
        col.reduce((acc, x) => acc + (x - m) ** 2, 0) / dof;
      return { varianza, dof };
    });

    const dof = varianzas.map(v => v.dof);
    const sumaDof = dof.reduce((a, b) => a + b, 0);

    if (sumaDof === 0) {
      throw new Error(
        'Cada operador necesita al menos 2 medidas válidas para calcular la varianza combinada'
      );
    }

    // pooled.var = sum(dof * variance) / sum(dof)
    const pooledVar =
      varianzas.reduce((acc, v) => acc + v.dof * v.varianza, 0) / sumaDof;

    // Medias por operador y media global
    const medias = columnas.map(col => this.stats.mean(col));
    const mediaGlobal = this.stats.mean(columnas.flat());

    // MS.entre = sum(n * (medias - mediaGlobal)^2) / (k - 1)
    const msEntre =
      medias.reduce((acc, m, i) => acc + n[i] * (m - mediaGlobal) ** 2, 0) /
      (k - 1);

    if (tipo === 'repetibilidad') {
      // repetibilidad = sqrt(pooled.var / n0)
      return {
        uncertainty: Math.sqrt(pooledVar / n0),
        dof: sumaDof,
      };
    }

    // reproducibilidad = sqrt(max(0, (MS.entre - pooled.var) / n0))
    return {
      uncertainty: Math.sqrt(Math.max(0, (msEntre - pooledVar) / n0)),
      dof: k - 1,
    };
  }

  // 7. RESOLUCIÓN — JCGM 100:2008 Annex F.2.2.1
  calcularResolucion(
    input: ResolucionInput,
    valRef: number,
    esPorcentaje: boolean = false
  ): UncertaintyOutput {
    const { minSignifDigit } = input;
    let uncertainty: number;

    if (!Number.isFinite(minSignifDigit) || minSignifDigit <= 0) {
      throw new Error('minSignifDigit debe ser un número finito y positivo');
    }

    if (!esPorcentaje) {
      // Calcular resolución en unidad
      uncertainty = minSignifDigit / Math.sqrt(12);
    } else {
      // Calcular resolución en % usando el valor mínimo absoluto de referencia
      const refAbs = Math.abs(valRef);
      if (!Number.isFinite(refAbs) || refAbs === 0) {
        throw new Error(
          'valRef debe ser un número finito y distinto de cero para calcular resolución en %'
        );
      }
      uncertainty = (minSignifDigit * 100) / refAbs / Math.sqrt(12);
    }

    return { uncertainty, dof: DOF_INF };
  }

  // 8. INCERTIDUMBRE COMBINADA Y GRADOS DE LIBERTAD EFECTIVOS — IEC 60060-2 & JCGM 100:2008
calcularIncertidumbreCombinada(input: CombinadaInput): CombinadaOutput {
  const { componentes } = input;

  if (!componentes?.length) {
    throw new Error('Debe proporcionar al menos una componente de incertidumbre');
  }

  const normalizadas = componentes.map((c, idx) => {
    const uncertainty = Number(c.uncertainty);
    if (!Number.isFinite(uncertainty) || uncertainty < 0) {
      throw new Error(`Incertidumbre inválida en componente [${idx}]`);
    }

    const esInfinito = Boolean(c.dof_inf);
    const dofRaw = Number(c.dof);

    if (!esInfinito && (!Number.isFinite(dofRaw) || dofRaw <= 0)) {
      throw new Error(`dof inválido en componente [${idx}] cuando dof_inf es falso`);
    }

    return {
      uncertainty,
      dof: esInfinito ? DOF_INF : dofRaw,
    };
  });

  // u.combinada = sqrt(sum(u^2))
  const sumaCuadrados = normalizadas.reduce(
    (acc, c) => acc + c.uncertainty ** 2,
    0
  );
  const uncertaintyCombinada = Math.sqrt(sumaCuadrados);

  if (uncertaintyCombinada === 0) {
    return {
      uncertaintyCombinada: 0,
      dofEfectivos: DOF,
      coefExpansion: this.stats.qtUpper(0.025, DOF),
      uncertaintyExpandida: 0,
      uncertaintyExpandidaK2: 0,
    };
  }

  // dof.efectivos = floor((u.combinada^4) / sum((u^4) / dof))
  const denominador = normalizadas.reduce(
    (acc, c) => acc + c.uncertainty ** 4 / c.dof,
    0
  );

  const dofEfectivos =
    denominador === 0
      ? DOF_INF
      : Math.floor(uncertaintyCombinada ** 4 / denominador);

  // coef.expansion = qt(0.025, dof.efectivos, lower.tail = FALSE)
  const coefExpansion = this.stats.qtUpper(0.025, dofEfectivos);

  return {
    uncertaintyCombinada,
    dofEfectivos,
    coefExpansion,
    uncertaintyExpandida: coefExpansion * uncertaintyCombinada,
    uncertaintyExpandidaK2: 2 * uncertaintyCombinada,
  };
}


}

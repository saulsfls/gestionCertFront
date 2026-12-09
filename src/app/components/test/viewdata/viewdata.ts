import { Component, signal, OnInit, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';

interface IconItem {
  label: string;
  category: string;
  html: string;
}
@Component({
  imports: [CommonModule],
  selector: 'app-viewdata',
  styleUrl: './viewdata.css',
  templateUrl: './viewdata.html',
})
export class Viewdata  {
  copiedIndex = signal<number | null>(null);
  lastCopiedHtml = signal<string | null>(null);

  readonly items: IconItem[] = [
    {
      label: 'Calculadora',
      category: 'Cálculo',
      html: '<i class="bi bi-calculator me-1 fs-5 text-primary"></i>'
    },
    {
      label: 'Calculadora rellena',
      category: 'Cálculo',
      html: '<i class="bi bi-calculator-fill me-1 fs-5 text-primary"></i>'
    },
    {
      label: 'Suma / Más',
      category: 'Operadores',
      html: '<i class="bi bi-plus-lg me-1 fs-5 text-success"></i>'
    },
    {
      label: 'Resta / Menos',
      category: 'Operadores',
      html: '<i class="bi bi-dash-lg me-1 fs-5 text-danger"></i>'
    },
    {
      label: 'Multiplicación / Por',
      category: 'Operadores',
      html: '<i class="bi bi-x-lg me-1 fs-5 text-dark"></i>'
    },
    {
      label: 'División / Barra',
      category: 'Operadores',
      html: '<i class="bi bi-slash-lg me-1 fs-5 text-secondary"></i>'
    },
    {
      label: 'Más / Menos (±)',
      category: 'Incertidumbre',
      html: '<i class="bi bi-plus-slash-minus me-1 fs-5 text-warning"></i>'
    },
    {
      label: 'Porcentaje (%)',
      category: 'Cálculo',
      html: '<i class="bi bi-percent me-1 fs-5 text-info"></i>'
    },
    {
      label: 'Secuencia numérica (123)',
      category: 'Datos',
      html: '<i class="bi bi-123 me-1 fs-5 text-primary"></i>'
    },
    {
      label: 'Infinito (∞)',
      category: 'Matemáticas',
      html: '<i class="bi bi-infinity me-1 fs-5 text-dark"></i>'
    },
    {
      label: 'Llaves / Conjuntos',
      category: 'Matemáticas',
      html: '<i class="bi bi-braces me-1 fs-5 text-secondary"></i>'
    },
    {
      label: 'Paréntesis / Agrupación',
      category: 'Matemáticas',
      html: '<i class="bi bi-parentheses me-1 fs-5 text-secondary"></i>'
    },
    {
      label: 'Gráfica al alza',
      category: 'Análisis',
      html: '<i class="bi bi-graph-up me-1 fs-5 text-success"></i>'
    },
    {
      label: 'Gráfica a la baja',
      category: 'Análisis',
      html: '<i class="bi bi-graph-down me-1 fs-5 text-danger"></i>'
    },
    {
      label: 'Gráfica de barras',
      category: 'Análisis',
      html: '<i class="bi bi-bar-chart-line me-1 fs-5 text-primary"></i>'
    },
    {
      label: 'Gráfica circular',
      category: 'Análisis',
      html: '<i class="bi bi-pie-chart-fill me-1 fs-5 text-info"></i>'
    },
    {
      label: 'Datos en portapapeles',
      category: 'Datos',
      html: '<i class="bi bi-clipboard-data me-1 fs-5 text-primary"></i>'
    },
    {
      label: 'Hoja de cálculo',
      category: 'Datos',
      html: '<i class="bi bi-file-earmark-spreadsheet me-1 fs-5 text-success"></i>'
    },
    {
      label: 'Tabla / Matriz',
      category: 'Datos',
      html: '<i class="bi bi-table me-1 fs-5 text-dark"></i>'
    },
    {
      label: 'Cuadrícula de datos',
      category: 'Datos',
      html: '<i class="bi bi-grid-3x3 me-1 fs-5 text-secondary"></i>'
    },
    {
      label: 'Reglas / Medición',
      category: 'Metrología',
      html: '<i class="bi bi-rulers me-1 fs-5 text-warning"></i>'
    },
    {
      label: 'Compás / Geometría',
      category: 'Metrología',
      html: '<i class="bi bi-compass me-1 fs-5 text-danger"></i>'
    },
    {
      label: 'Área / Contorno',
      category: 'Geometría',
      html: '<i class="bi bi-bounding-box me-1 fs-5 text-info"></i>'
    },
    {
      label: 'Procesamiento / CPU',
      category: 'Cómputo',
      html: '<i class="bi bi-cpu me-1 fs-5 text-dark"></i>'
    }
  ];

  async copySnippet(html: string, index: number): Promise<void> {
    try {
      await navigator.clipboard.writeText(html);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = html;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }

    this.copiedIndex.set(index);
    this.lastCopiedHtml.set(html);

    setTimeout(() => {
      if (this.copiedIndex() === index) {
        this.copiedIndex.set(null);
      }
    }, 1500);
  }
}

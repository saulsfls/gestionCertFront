// src/app/app.routes.ts
import { Routes } from '@angular/router';
import { authGuard } from './guard/auth.guard';
import { Newcert } from './components/cert/newcert/newcert';
import { Viewcert } from './components/cert/viewcert/viewcert';
import { Pimage } from './components/test/pimage/pimage';
import { Editcert } from './components/cert/editcert/editcert';
import { admincert } from './components/cert/admincert/admincert';
import { Listcert } from './components/cert/listcert/listcert';
import { Calcmc } from './components/cmc/calcmc/calcmc';
import { Inicio } from './components/core/inicio/inicio';
import { Cmcparamsvf } from './components/cmc/cmcparamsvf/cmcparamsvf';
import { Viewcmc } from './components/cmc/viewcmc/viewcmc';
import { Listcmc } from './components/cmc/listcmc/listcmc';
import { Editcmc } from './components/cmc/editcmc/editcmc';
import { Alertconf } from './components/test/alertconf/alertconf';
import { Viewdata } from './components/test/viewdata/viewdata';
import { Cmcsr } from './components/cmc/cmcsr/cmcsr';
import { admininc } from './components/incertidumbres/admininc/admininc';
import { Admincatalogo } from './components/cert/admincatalogo/admincatalogo';
import { Tomadatosexp } from './components/incertidumbres/tomadatos/tomadatosexp/tomadatosexp';
import { Adminhojadatos } from './components/incertidumbres/adminhojadatos/adminhojadatos';
import { Edithojadatos } from './components/incertidumbres/tomadatos/edithojadatos/edithojadatos';
import { Calcrepetreprod } from './components/incertidumbres/base/calcrepetreprod/calcrepetreprod';
import { Viewhojadatos } from './components/incertidumbres/viewhojadatos/viewhojadatos';
import { Listcalinc } from './components/incertidumbres/listcalinc/listcalinc';
import { Tomadatoscert } from './components/incertidumbres/tomadatos/tomadatoscert/tomadatoscert';
import { Calbaseinc } from './components/incertidumbres/base/calbaseinc/calbaseinc';
import { Viewpt } from './components/cert/viewpt/viewpt';
import { Confpresupuesto } from './components/presupuesto/confpresupuesto/confpresupuesto';
import { Viewpresupuesto } from './components/presupuesto/viewpresupuesto/viewpresupuesto';
import { Listpresupuesto } from './components/presupuesto/listpresupuesto/listpresupuesto';
import { Tomadatosspec } from './components/incertidumbres/tomadatos/tomadatosspec/tomadatosspec';
//import { Repetyreprod } from './components/incertidumbres/base/repetyreprod/repetyreprod';

export const routes: Routes = [
  //Rutas publicas
  { path: '', component: Inicio, title: 'Gestion de Certificados'},
  { path: 'inicio', component: Inicio, title: 'Gestion de Certificados'},
  { path: 'alert-conf', component: Alertconf, title: 'Configuracion de Alertas'},

  //Rutas privadas protegidas
  {
    path: '',
    canActivateChild: [authGuard],
    children: [
      //Rutas de componentes de prueba y de informacion
      { path: 'pimage', component: Pimage, title: 'Procesamiento de imagen' },
      { path: 'view-data', component: Viewdata, title: 'Muestra de datos'},
      { path: 'view-pt', component: Viewpt, title: 'Procedimientos Tecnicos'},
      //Rutas del Certificado
      { path: 'new-cert', component: Newcert, title: 'Nuevo certificado' },
      { path: 'edit-cert/:id', component: Editcert, title: 'Editar Certificado'},
      { path: 'admin-cert', component: admincert, title: 'Administrar Certificados'},
      { path: 'list-cert', component: Listcert,  title: 'Lista de Certificados'},
      { path: 'view-cert/:id', component: Viewcert, title: 'Detalle del Certificado'},
      { path: 'admin-titles-units', component: Admincatalogo, title: 'Adiministracionde titulos y unidades'},
      //Rutas del CMC
      { path: 'calcmc', component: Calcmc, title: 'Modulo de calculo del CMC'},
      { path: 'cmc-create', component: Cmcparamsvf,  title: 'Parametros del CMC'},
      { path: 'cmc-view/:id', component: Viewcmc, title: 'Detalle del Calculo'},
      { path: 'cmc-view', component: Viewcmc, title: 'Detalle del Calculo'},
      { path: 'cmc-results', component: Cmcsr, title: 'Detalle y guardado del calculo del CMC'},
      { path: 'cmc-list', component: Listcmc, title: 'Lista de CMC'},
      { path: 'cmc-edit', component: Editcmc, title: 'Editar CMC'},
      //Rutas de administracion de incertidumbres
      { path: 'inc-admin', component: admininc, title: 'Administrar Fuentes de incertidumbre'},
      //Rutas de las hojas de datos
      { path: 'toma-datos-exp', component: Tomadatosexp, title: 'Toma de Reproducibilidad y Repetibilidad'},
      { path: 'toma-datos-cert', component: Tomadatoscert, title: 'Toma del certificado de calibracion'},
      { path: 'toma-datos-spec', component: Tomadatosspec, title: 'Toma de datos del fabricante'},
      { path: 'toma-datos-exp-edit/:id', component: Edithojadatos, title: 'Editar Toma de Datos'},
      { path: 'hoja-datos-admin', component: Adminhojadatos, title: 'Administracion de hojas de datos'},
      { path: 'hoja-datos-view/:id', component: Viewhojadatos, title: 'Detalle de la hoja de datos'},
      //Rutas del calculo de incertidumbre
      { path: 'list-cal-inc', component: Listcalinc, title: 'Calculos realizados, de las incertidumbres'},
      { path: 'cal-repet-reprod', component: Calcrepetreprod, title: 'Calculo de de repetibilidad y reproducibilidad'},
      { path: 'cal-inc-cert', component: Calbaseinc, title: 'Calculo de las incertidumbres del Certificado'},
      //Rutas de la generacion del presupuesto
      { path: 'cal-budget', component: Confpresupuesto, title: 'Nuevo Presupuesto de Incertidumbre' },
      { path: 'list-budget', component: Listpresupuesto, title: 'Lista de Presupuestos Calculados'},
      { path: 'view-budget', component: Viewpresupuesto, title: 'Detalle del presupuesto'}
    ]
  },
  // Fallback
  { path: '**', redirectTo: 'inicio' }
];




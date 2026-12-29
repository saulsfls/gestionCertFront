// src/app/components/layout/navbar/navbar.ts
import { Component, HostListener, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { AuthService } from '../../../services/auth/auth.service';

type DropdownName = 'herramientas' | 'certificados' | 'cmc' | 'incertidumbres' | 'toma_datos' | 'calculo';
type SubmenuName = 'certificadosAdmin' | 'tomaAdmin';

@Component({
  selector: 'app-navbar',
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './navbar.html',
  styleUrl: './navbar.css',
})
export class Navbar {
  isCollapsed = true;

  private authService = inject(AuthService);
  isLoggedIn = this.authService.isLoggedIn;

  dropdowns: Record<DropdownName, boolean> = {
    herramientas: false,
    certificados: false,
    cmc: false,
    incertidumbres: false,
    toma_datos: false,
    calculo: false,
  };

  submenus: Record<SubmenuName, boolean> = {
    certificadosAdmin: false,
    tomaAdmin : false
  };

  private resetDropdowns(): Record<DropdownName, boolean> {
    return {
      herramientas: false,
      certificados: false,
      cmc: false,
      incertidumbres: false,
      toma_datos: false,
      calculo: false,
    };
  }

  private resetSubmenus(): Record<SubmenuName, boolean> {
    return {
      certificadosAdmin: false,
      tomaAdmin: false,
    };
  }

  @HostListener('document:click')
  closeAllDropdowns(): void {
    this.dropdowns = this.resetDropdowns();
    this.submenus = this.resetSubmenus();
  }

  closeAllMenus(): void {
    this.isCollapsed = true;
    this.closeAllDropdowns();
  }

  toggleDropdown(event: Event, name: DropdownName): void {
    event.stopPropagation();
    const wasOpen = this.dropdowns[name];
    this.dropdowns = this.resetDropdowns();
    this.submenus = this.resetSubmenus();
    this.dropdowns[name] = !wasOpen;
  }

  toggleSubmenu(event: Event, key: SubmenuName): void {
    event.preventDefault();
    event.stopPropagation();
    const wasOpen = this.submenus[key];
    this.submenus = this.resetSubmenus();
    this.submenus[key] = !wasOpen;
  }
}

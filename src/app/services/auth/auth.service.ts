// src/app/services/auth/auth.service.ts
import { Injectable, computed, signal } from '@angular/core';

export interface User {
  id_user: string;
  username: string;
  espoToken: string;
}

interface CachedUnlockToken {
  token: string;
  userKey: string; // asocia el token al usuario activo (id_user / username)
  expiresAt: number; // epoch ms
}

// 🔑 Claves reales de EspoCRM (sin cambios)
const ESPO_USER_ID_KEY = 'espo-user-lastUserId';
const ESPO_USER_AUTH_KEY = 'espo-user-auth';

// 🔑 Clave para el token de desbloqueo en caché (localStorage)
const LOCAL_UNLOCK_TOKEN_KEY = 'app-local-unlock-token';

// 🔑 Tiempo de vida del token en caché: 4 horas
const UNLOCK_TTL_MS = 4 * 60 * 60 * 1000;

// 🔑 Contraseña local fija (hardcoded)
const LOCAL_PASSWORD = 'hvtestadmin';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly _user = signal<User | null>(this.readUserFromStorage());
  private readonly _unlocked = signal<boolean>(this.hasValidUnlockToken());

  readonly user = this._user.asReadonly();
  readonly isLoggedIn = computed(() => this._user() !== null);
  readonly isUnlocked = this._unlocked.asReadonly();

  // USUARIO (igual que antes)

  getUser(): User | null {
    return this._user();
  }

  getToken(): string | null {
    const currentUser = this._user();
    return currentUser?.espoToken ? currentUser.espoToken : null;
  }

  hasValidSession(): boolean {
    const stored = this.readUserFromStorage();
    if (stored) {
      if (stored.id_user !== this._user()?.id_user) {
        this._user.set(stored);
      }
      this._unlocked.set(this.hasValidUnlockToken());
      return true;
    }
    return false;
  }

  login(): boolean {
    const stored = this.readUserFromStorage();
    if (stored) {
      this._user.set(stored);
      this._unlocked.set(this.hasValidUnlockToken());
      return true;
    }
    return false;
  }

  logout(): void {
    localStorage.removeItem(ESPO_USER_ID_KEY);
    localStorage.removeItem(ESPO_USER_AUTH_KEY);
    this.clearUnlockToken();
    this._user.set(null);
  }

  addUser(
    username: string = 'testuser',
    id_user: string = 'test_user',
    espoToken: string = 'c252fdda0142bedc99e277bcb6b90a3f'
  ): User {
    const previousUserKey = this.getActiveUserKey();
    const user: User = { id_user, username, espoToken };
    localStorage.setItem(ESPO_USER_ID_KEY, id_user);
    localStorage.setItem(ESPO_USER_AUTH_KEY, btoa(`${username}:${espoToken}`));
    this._user.set(user);

    const nextUserKey = this.getActiveUserKey();
    if (previousUserKey && previousUserKey !== nextUserKey) {
      this.clearUnlockToken();
    }
    this._unlocked.set(this.hasValidUnlockToken());
    return user;
  }

  clearUser(): void {
    this.logout();
  }

  // CONTRASEÑA LOCAL + TOKEN EN CACHÉ ASOCIADO AL USUARIO

  /**
   * Devuelve true si existe un token válido, no expirado y perteneciente
   * al usuario activo; de lo contrario devuelve false.
   */
  isSessionUnlocked(): boolean {
    const valid = this.hasValidUnlockToken();
    this._unlocked.set(valid);
    return valid;
  }

  /**
   * Valida la contraseña contra el valor fijo del código.
   * Si coincide y hay un usuario activo, genera y guarda un token de 4 horas
   * asociado a ese usuario y devuelve true; en caso contrario devuelve false.
   */
  loginWithPassword(password: string): boolean {
    if (!password) return false;

    const activeUserKey = this.getActiveUserKey();
    if (!activeUserKey) {
      this.clearUnlockToken();
      this._unlocked.set(false);
      return false;
    }

    const ok = this.constantTimeEqualStr(password, LOCAL_PASSWORD);
    if (ok) {
      this.saveUnlockToken(activeUserKey, UNLOCK_TTL_MS);
      this._unlocked.set(true);
      return true;
    }

    this.clearUnlockToken();
    this._unlocked.set(false);
    return false;
  }

  /** Bloquea la sesión eliminando el token en caché (pide contraseña otra vez sin cerrar sesión Espo). */
  lock(): void {
    this.clearUnlockToken();
    this._unlocked.set(false);
  }

  // STORAGE / HELPERS

  private getActiveUserKey(): string | null {
    const current = this._user() ?? this.readUserFromStorage();
    if (!current) return null;

    const id = current.id_user?.trim();
    const name = current.username?.trim();
    if (!id && !name) return null;

    return `${id || ''}::${name || ''}`;
  }

  private saveUnlockToken(userKey: string, ttlMs: number): void {
    try {
      const payload: CachedUnlockToken = {
        token: this.generateRandomToken(),
        userKey,
        expiresAt: Date.now() + ttlMs,
      };
      localStorage.setItem(LOCAL_UNLOCK_TOKEN_KEY, JSON.stringify(payload));
    } catch {
      /* noop */
    }
  }

  private clearUnlockToken(): void {
    try {
      localStorage.removeItem(LOCAL_UNLOCK_TOKEN_KEY);
    } catch {
      /* noop */
    }
  }

  private hasValidUnlockToken(): boolean {
    try {
      const activeUserKey = this.getActiveUserKey();
      if (!activeUserKey) {
        this.clearUnlockToken();
        return false;
      }

      const raw = localStorage.getItem(LOCAL_UNLOCK_TOKEN_KEY);
      if (!raw) return false;

      const parsed = JSON.parse(raw) as Partial<CachedUnlockToken>;
      if (typeof parsed.token !== 'string' || !parsed.token) {
        this.clearUnlockToken();
        return false;
      }
      if (typeof parsed.userKey !== 'string' || parsed.userKey !== activeUserKey) {
        this.clearUnlockToken();
        return false;
      }
      if (typeof parsed.expiresAt !== 'number' || Date.now() >= parsed.expiresAt) {
        this.clearUnlockToken();
        return false;
      }

      return true;
    } catch {
      this.clearUnlockToken();
      return false;
    }
  }

  private generateRandomToken(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  }

  private readUserFromStorage(): User | null {
    try {
      const rawAuth = localStorage.getItem(ESPO_USER_AUTH_KEY);
      const rawId = localStorage.getItem(ESPO_USER_ID_KEY);
      if (!rawAuth && !rawId) return null;

      let username = ' ';
      let token = ' ';
      let id_user = rawId ? rawId.trim() : ' ';

      if (rawAuth) {
        try {
          const partes = atob(rawAuth).split(':');
          if (partes.length === 2) {
            username = partes[0];
            token = partes[1];
          }
        } catch {
          /* noop */
        }
      }

      return {
        id_user: id_user || ' ',
        username: username || ' ',
        espoToken: token || ' ',
      };
    } catch {
      return this._user();
    }
  }

  /**
   * Comparación en tiempo constante de dos strings.
   * Evita filtrar información por longitud o por corto-circuito.
   */
  private constantTimeEqualStr(a: string, b: string): boolean {
    const len = Math.max(a.length, b.length);
    let diff = a.length ^ b.length;
    for (let i = 0; i < len; i++) {
      diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
    }
    return diff === 0;
  }
}

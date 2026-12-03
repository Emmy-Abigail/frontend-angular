
import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  effect,
  inject,
  OnInit,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/services/auth';
import { RecaptchaService } from '../../../core/services/recaptcha.service';
import { ThemeService } from '../../../core/services/theme.service';

@Component({
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  selector: 'app-recuperar-password',
  styleUrl: './recuperar-password.css',
  templateUrl: './recuperar-password.html',
})
export class RecuperarPassword implements OnInit, AfterViewInit {
  private authService = inject(AuthService);
  private recaptchaService = inject(RecaptchaService);
  private themeService = inject(ThemeService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private cdr = inject(ChangeDetectorRef);

  private viewReady = false;

  private themeEffect = effect(() => {
    const theme = this.themeService.theme();

    if (this.viewReady) {
      this.renderRecaptcha(theme);
    }
  });

  correo = '';
  enviado = false;
  cargando = false;
  errorMsg = '';

  recaptchaWidgetId: number | null = null;
  recaptchaToken = '';

  origenRol: 'admin' | 'conductor' | 'operador' = 'admin';

  get loginOrigenPath(): string {
    if (this.origenRol === 'conductor') return '/login/conductor';
    if (this.origenRol === 'operador') return '/login/operador';
    return '/login/admin';
  }

  ngOnInit(): void {
    const origenParam = this.route.snapshot.queryParamMap.get('origen');
    const ultimoLogin = sessionStorage.getItem('ultimo_login');
    const origen = origenParam || ultimoLogin;

    if (origen === 'conductor' || origen === 'operador' || origen === 'admin') {
      this.origenRol = origen as 'admin' | 'conductor' | 'operador';
    }

    sessionStorage.setItem('ultimo_login', this.origenRol);
  }

  ngAfterViewInit(): void {
    this.viewReady = true;
    this.renderRecaptcha(this.themeService.theme());
  }

  private renderRecaptcha(theme: 'light' | 'dark'): void {
    this.recaptchaToken = '';
    this.recaptchaWidgetId = null;

    this.recaptchaService
      .render(
        'recaptcha-recuperar',
        (token) => {
          this.recaptchaToken = token;
          this.errorMsg = '';
          this.cdr.markForCheck();
        },
        () => {
          this.recaptchaToken = '';
          this.cdr.markForCheck();
        },
        theme
      )
      .then((widgetId) => {
        this.recaptchaWidgetId = widgetId;
        this.cdr.markForCheck();
      });
  }

  solicitarRecuperacion(): void {
    if (!this.correo.trim() || !this.correo.includes('@')) {
      this.errorMsg = 'Ingrese un correo electrónico válido.';
      return;
    }

    let token = this.recaptchaToken;

    if (!token) {
      token = this.recaptchaService.getResponse(this.recaptchaWidgetId);
    }

    if (!token) {
      this.errorMsg = 'Por favor, complete la verificación reCAPTCHA.';
      return;
    }

    this.cargando = true;
    this.errorMsg = '';
    this.cdr.markForCheck();

    this.authService
      .requestPasswordReset(this.correo.trim().toLowerCase(), token)
      .subscribe({
        next: () => {
          this.recaptchaService.reset(this.recaptchaWidgetId);
          this.recaptchaToken = '';
          this.cargando = false;
          this.enviado = true;
          this.cdr.markForCheck();
        },
        error: (err) => {
          this.recaptchaService.reset(this.recaptchaWidgetId);
          this.recaptchaToken = '';
          this.cargando = false;

          const errorCode = err.error?.error;

          if (errorCode === 'captcha_invalido') {
            this.errorMsg =
              err.error?.message ||
              'La verificación CAPTCHA es inválida o ha expirado. Vuelve a marcar la casilla.';
          } else if (
            errorCode === 'captcha_no_disponible' ||
            err.status === 503
          ) {
            this.errorMsg =
              err.error?.message ||
              'No se pudo verificar el CAPTCHA. Intenta nuevamente en unos segundos.';
          } else if (err.status === 0) {
            this.errorMsg =
              'No se pudo conectar con el servidor. Comprueba tu conexión e inténtalo nuevamente.';
          } else {
            this.errorMsg =
              'No fue posible procesar la solicitud. Inténtalo nuevamente más tarde.';
          }

          this.cdr.markForCheck();
        },
      });
  }

  reenviarCorreo(): void {
    this.enviado = false;
    this.errorMsg = '';
    this.recaptchaToken = '';
    this.recaptchaWidgetId = null;
    this.cdr.detectChanges();
    this.renderRecaptcha(this.themeService.theme());
  }

  volverAlLogin(): void {
    this.router.navigate([this.loginOrigenPath]);
  }
}

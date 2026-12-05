
import { Injectable } from '@angular/core';
import { environment } from '../../../environments/environment';

export type RecaptchaTheme = 'light' | 'dark';

@Injectable({
  providedIn: 'root',
})
export class RecaptchaService {
  private readonly renderRequests = new Map<string, number>();

  getSiteKey(): string {
    if (typeof window !== 'undefined') {
      const host = window.location.hostname;

      if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
        return environment.recaptchaTestSiteKey;
      }
    }

    return environment.recaptchaSiteKey;
  }

  render(
    container: string | HTMLElement,
    onCallback: (token: string) => void,
    onExpired?: () => void,
    theme: RecaptchaTheme = 'light'
  ): Promise<number | null> {
    return new Promise((resolve) => {
      let attempts = 0;

      const containerKey =
        typeof container === 'string'
          ? container
          : container.id || 'recaptcha-container';

      const requestId =
        (this.renderRequests.get(containerKey) || 0) + 1;

      this.renderRequests.set(containerKey, requestId);

      const checkAndRender = () => {
        if (this.renderRequests.get(containerKey) !== requestId) {
          resolve(null);
          return;
        }

        attempts++;

        const grecaptcha = (window as any).grecaptcha;

        const elem =
          typeof container === 'string'
            ? document.getElementById(container)
            : container;

        if (!elem) {
          if (attempts < 50) {
            setTimeout(checkAndRender, 100);
          } else {
            resolve(null);
          }

          return;
        }

        if (
          grecaptcha &&
          typeof grecaptcha.render === 'function'
        ) {
          try {
            // Google no permite reutilizar un contenedor que ya fue
            // utilizado para renderizar otro widget.
            // Creamos un nodo nuevo conservando su identificador.
            const newContainer = elem.cloneNode(false) as HTMLElement;

            elem.replaceWith(newContainer);

            const widgetId = grecaptcha.render(newContainer, {
              sitekey: this.getSiteKey(),
              theme,
              callback: (token: string) => {
                onCallback(token);
              },
              'expired-callback': () => {
                onExpired?.();
              },
            });

            resolve(widgetId);
          } catch (error) {
            console.error('Error al renderizar reCAPTCHA:', error);
            resolve(null);
          }
        } else if (attempts < 50) {
          setTimeout(checkAndRender, 100);
        } else {
          console.error('Google reCAPTCHA no está disponible.');
          resolve(null);
        }
      };

      checkAndRender();
    });
  }

  getResponse(widgetId?: number | null): string {
    const grecaptcha = (window as any).grecaptcha;

    if (
      grecaptcha &&
      typeof grecaptcha.getResponse === 'function'
    ) {
      try {
        return widgetId !== null && widgetId !== undefined
          ? grecaptcha.getResponse(widgetId)
          : grecaptcha.getResponse();
      } catch {
        return '';
      }
    }

    return '';
  }

  reset(widgetId?: number | null): void {
    const grecaptcha = (window as any).grecaptcha;

    if (
      grecaptcha &&
      typeof grecaptcha.reset === 'function'
    ) {
      try {
        if (widgetId !== null && widgetId !== undefined) {
          grecaptcha.reset(widgetId);
        } else {
          grecaptcha.reset();
        }
      } catch (error) {
        console.warn('No se pudo reiniciar reCAPTCHA:', error);
      }
    }
  }
}

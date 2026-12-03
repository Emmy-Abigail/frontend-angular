import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { TrackingResponse } from '../models/tracking.models';

@Injectable({
  providedIn: 'root',
})
export class TrackingService {
  private http = inject(HttpClient);

  getTracking(
    trackingId: string,
    recaptchaToken: string
  ): Observable<TrackingResponse> {
    const codigo = trackingId.trim().toUpperCase();

    const headers = new HttpHeaders({
      'X-Recaptcha-Token': recaptchaToken,
    });

    return this.http.get<TrackingResponse>(
      `${environment.apiUrl}/tracking/${encodeURIComponent(codigo)}`,
      { headers }
    );
  }
}
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  inject,
  OnDestroy,
} from '@angular/core';
import * as L from 'leaflet';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import {
  OperadorService,
  DireccionSugerencia,
} from '../../core/services/operador.service';
import { CatalogService } from '../../core/services/catalog.service';
import { District } from '../../core/models/catalog.models';

type EstadoPaquete =
  | 'EN RUTA'
  | 'EN ALMACEN'
  | 'ASIGNADO'
  | 'ENTREGADO'
  | 'FALLIDO';

interface PaqueteDetalle {
  id?: number;
  tracking: string;
  remitente: string;
  correoRemitente?: string;
  destinatario: string;
  correoDestinatario?: string;
  destino: string;
  estado: EstadoPaquete;
  lote: string;
  fechaIngreso: string;
  horaIngreso: string;
  fechaEstimadaEntrega: string;
  documentoRemitente?: string;
  celularRemitente?: string;
  documentoDestinatario?: string;
  celularDestinatario?: string;
  direccionEntrega?: string;
  referenciaEntrega?: string;
  coordenadas?: { lat: number; lng: number };
  pesoReal?: string;
  pesoFacturable?: string;
  medidas?: string;
  pesoVolumetrico?: string;
  factorZona?: string;
  costo?: string;
  zonaLote?: string;
  vehiculo?: string;
  conductor?: string;
  placa?: string;
  fechaAsignacion?: string;
  horaAsignacion?: string;
  operador?: string;
  fechaRuta?: string;
  horaRuta?: string;
  fechaEntrega?: string;
  comentarioEntrega?: string;
  motivoFallo?: string;
  observacionConductor?: string;
  historial?: any[];
  tieneEvidencia?: boolean;
}

@Component({
  selector: 'app-detalle-paquete',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './detalle-paquete.html',
  styleUrl: './detalle-paquete.css',
})
export class DetallePaquete implements AfterViewInit, OnDestroy {
  private readonly operadorService = inject(OperadorService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly catalogService = inject(CatalogService);

  distritos: District[] = [];
  private distritoNombrePendiente = '';
  reintentosRestantes: number | null = null;
  nuevoCostoEstimado: number | null = null;

  paquete: PaqueteDetalle | null = null;

  constructor(
    private readonly route: ActivatedRoute,
    private readonly router: Router,
  ) {
    this.route.paramMap.subscribe((params) => {
      const tracking = params.get('tracking');

      if (tracking) {
        this.cargarPaquete(tracking);
      }
    });
  }

  get estadoEsEnRuta(): boolean {
    return this.paquete?.estado === 'EN RUTA';
  }

  get estadoEsEntregado(): boolean {
    return this.paquete?.estado === 'ENTREGADO';
  }

  get estadoEsFallido(): boolean {
    return this.paquete?.estado === 'FALLIDO';
  }

  volverAConsulta(): void {
    void this.router.navigate(['/operador/consulta-paquetes']);
  }

  volver(): void {
    this.volverAConsulta();
  }

  cargando = false;
  errorMensaje = '';

  reasignando = false;
  errorReasignacion = '';
  mensajeReasignacion = '';
  paqueteReintentadoId: number | null = null;
  mostrarModalConfirmacionReasignar = false;

  requiereCorregirDireccion = false;
  yaReasignado = false;
  reintentoTrackingId: string | null = null;
  direccionGuardada = false;
  errorDireccion = '';
  mensajeDireccionGuardada = '';
  motivoFalloCodigo = '';

  sugerenciasDireccion: DireccionSugerencia[] = [];
  buscandoDirecciones = false;
  geocodificandoPunto = false;
  coordenadasDireccion: { lat: number; lng: number } | null = null;

  private debounceBusqueda: ReturnType<typeof setTimeout> | null = null;
  private mapaDireccion?: L.Map;
  private marcadorDireccion?: L.Marker;
  private mapaInicializado = false;
  private ultimaBusquedaDireccion = '';
  private iconoMarcadorDireccion?: L.Icon;

  ngAfterViewInit(): void {
    // El formulario aparece después de cargar el paquete.
    // El mapa se inicializa desde cargarPaquete().
  }

  ngOnDestroy(): void {
    if (this.debounceBusqueda) {
      clearTimeout(this.debounceBusqueda);
    }

    this.mapaDireccion?.remove();

    if (this.urlEvidencia) {
      URL.revokeObjectURL(this.urlEvidencia);
    }

    if (this.urlEvidenciaPreview) {
      URL.revokeObjectURL(this.urlEvidenciaPreview);
    }
  }

  get esRechazadoPorDestinatario(): boolean {
    if (this.paquete?.estado !== 'FALLIDO') return false;

    const motivo = (this.paquete?.motivoFallo || '').toLowerCase();
    const codigo = (this.motivoFalloCodigo || '').toUpperCase();

    return codigo === 'RECHAZADO' || motivo.includes('rechaz');
  }

  formDireccion: {
    tipo_via: string;
    nombre_via: string;
    numero: string;
    manzana: string;
    lote: string;
    referencia: string;
    ubigeo_distrito?: string;
  } = {
    tipo_via: 'Av.',
    nombre_via: '',
    numero: '',
    manzana: '',
    lote: '',
    referencia: '',
    ubigeo_distrito: '',
  };

  direccionOriginal: {
    tipo_via: string;
    nombre_via: string;
    numero: string;
    manzana: string;
    lote: string;
    referencia: string;
    ubigeo_distrito?: string;
  } = {
    tipo_via: '',
    nombre_via: '',
    numero: '',
    manzana: '',
    lote: '',
    referencia: '',
    ubigeo_distrito: '',
  };

  private obtenerIconoMarcador(): L.Icon {
    if (!this.iconoMarcadorDireccion) {
      this.iconoMarcadorDireccion = L.icon({
        iconUrl: 'assets/marker-icon.png',
        iconRetinaUrl: 'assets/marker-icon-2x.png',
        shadowUrl: 'assets/marker-shadow.png',
        iconSize: [25, 41],
        iconAnchor: [12, 41],
        popupAnchor: [1, -34],
        shadowSize: [41, 41],
      });
    }

    return this.iconoMarcadorDireccion;
  }

  private inicializarMapaDireccion(): void {
    if (typeof window === 'undefined' || this.mapaInicializado) {
      return;
    }

    const contenedor = document.getElementById(
      'mapa-correccion-direccion',
    );

    if (!contenedor) return;

    const distritoInicial = this.distritos.find(
      (item) => item.ubigeo === this.formDireccion.ubigeo_distrito,
    ) as (District & { lat?: number; lng?: number }) | undefined;

    const puntoInicial =
      this.coordenadasDireccion || this.paquete?.coordenadas;

    const centroDistrito =
      distritoInicial?.lat && distritoInicial?.lng
        ? { lat: distritoInicial.lat, lng: distritoInicial.lng }
        : null;

    const inicial = puntoInicial || centroDistrito || {
      lat: -12.0464,
      lng: -77.0428,
    };

    this.mapaDireccion = L.map(contenedor, {
      zoomControl: true,
      scrollWheelZoom: true,
    }).setView(
      [inicial.lat, inicial.lng],
      puntoInicial ? 17 : centroDistrito ? 15 : 12,
    );

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap',
      maxZoom: 19,
    }).addTo(this.mapaDireccion);

    this.mapaInicializado = true;

    if (this.coordenadasDireccion || this.paquete?.coordenadas) {
      this.colocarMarcadorDireccion(
        inicial.lat,
        inicial.lng,
        false,
      );
    }

    this.mapaDireccion.on('click', (evento: L.LeafletMouseEvent) => {
      this.colocarMarcadorDireccion(
        evento.latlng.lat,
        evento.latlng.lng,
        true,
      );
    });

    setTimeout(() => {
      this.mapaDireccion?.invalidateSize();
    }, 150);
  }

  private colocarMarcadorDireccion(
    lat: number,
    lng: number,
    geocodificar: boolean,
  ): void {
    this.coordenadasDireccion = { lat, lng };

    // Si el mapa todavía no existe, intentar inicializarlo antes de
    // colocar el marcador. Esto evita perder la ubicación al seleccionar
    // una sugerencia mientras el formulario termina de renderizarse.
    if (!this.mapaDireccion) {
      this.inicializarMapaDireccion();
    }

    if (this.mapaDireccion) {
      if (!this.marcadorDireccion) {
        this.marcadorDireccion = L.marker([lat, lng], {
          draggable: true,
          icon: this.obtenerIconoMarcador(),
          autoPan: true,
        }).addTo(this.mapaDireccion);

        this.marcadorDireccion.on('dragend', () => {
          const punto = this.marcadorDireccion!.getLatLng();

          this.colocarMarcadorDireccion(
            punto.lat,
            punto.lng,
            true,
          );
        });
      } else {
        this.marcadorDireccion.setLatLng([lat, lng]);
      }

      this.mapaDireccion.setView(
        [lat, lng],
        Math.max(this.mapaDireccion.getZoom(), 16),
      );
    }

    this.direccionGuardada = false;
    this.errorDireccion = '';

    if (geocodificar) {
      this.geocodificarPuntoDireccion(lat, lng);
    }

    this.cdr.markForCheck();
  }

  private geocodificarPuntoDireccion(
    lat: number,
    lng: number,
  ): void {
    this.geocodificandoPunto = true;

    this.operadorService.geocodificarInverso(lat, lng).subscribe({
      next: (res) => {
        this.geocodificandoPunto = false;

        const item = res?.data;

        if (item) {
          if (item.ubigeo_distrito) {
            this.formDireccion.ubigeo_distrito =
              item.ubigeo_distrito;
          }

          if (item.tipo_via) {
            this.formDireccion.tipo_via = item.tipo_via;
          }

          if (item.nombre_via) {
            this.formDireccion.nombre_via = item.nombre_via;
          }

          if (item.numero) {
            this.formDireccion.numero = item.numero;
          }

          this.cotizarNuevaDireccion();
        }

        this.cdr.markForCheck();
      },
      error: () => {
        this.geocodificandoPunto = false;
        this.cdr.markForCheck();
      },
    });
  }

  private obtenerNombreViaYNumero(): { nombreVia: string; numero: string } {
    const texto = (this.formDireccion.nombre_via || '').trim();
    const coincidencia = texto.match(/\s+(\d{1,5}[A-Za-z]?)$/);

    if (coincidencia) {
      return {
        nombreVia: texto.slice(0, coincidencia.index).trim(),
        // Si el operador escribe el número en Nombre de vía, ese valor
        // prevalece sobre el número que estuviera previamente en su campo.
        numero: coincidencia[1],
      };
    }

    return {
      nombreVia: texto,
      numero: (this.formDireccion.numero || '').trim(),
    };
  }

  private construirConsultaDireccion(): string {
    const distrito = this.distritos.find(
      (d) => d.ubigeo === this.formDireccion.ubigeo_distrito,
    );
    const { nombreVia, numero } = this.obtenerNombreViaYNumero();

    return [
      this.formDireccion.tipo_via,
      nombreVia,
      numero,
      this.formDireccion.manzana.trim()
        ? `Mz. ${this.formDireccion.manzana.trim()}`
        : '',
      this.formDireccion.lote.trim()
        ? `Lt. ${this.formDireccion.lote.trim()}`
        : '',
      distrito?.nombre_mostrado || '',
      'Lima Perú',
    ]
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private async geocodificarDireccionConNumero(
    nombreVia: string,
    numero: string,
  ): Promise<DireccionSugerencia | null> {
    const distrito = this.distritos.find(
      (item) => item.ubigeo === this.formDireccion.ubigeo_distrito,
    );

    if (!distrito) return null;

    const nombreDistrito = distrito.nombre_mostrado;
    const nombreViaLimpio = nombreVia.replace(
      /^(Carlos|Don|San|Santa|Mariscal|Coronel|General|Doctor|Dr\.|Ing\.)\s+/i,
      '',
    );
    const consulta = [
      nombreViaLimpio,
      numero,
      nombreDistrito,
      'Lima Perú',
    ]
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);

    try {
      const url =
        'https://nominatim.openstreetmap.org/search?format=json' +
        `&q=${encodeURIComponent(consulta)}&limit=5&addressdetails=1`;
      const respuesta = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });

      if (!respuesta.ok) return null;

      const resultados = await respuesta.json();
      if (!Array.isArray(resultados) || resultados.length === 0) {
        return null;
      }

      const normalizar = (valor: string): string =>
        valor
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .trim();

      const distritoBuscado = normalizar(nombreDistrito);
      const resultado = resultados.find((item: any) => {
        const address = item?.address || {};
        const nombresDistrito = [
          address.suburb,
          address.city_district,
          address.district,
          address.municipality,
          address.city,
          address.town,
          address.village,
        ]
          .filter(Boolean)
          .map((valor: string) => normalizar(valor));

        return nombresDistrito.some(
          (valor: string) =>
            valor === distritoBuscado ||
            valor.includes(distritoBuscado) ||
            distritoBuscado.includes(valor),
        );
      });

      if (!resultado) return null;

      const lat = Number(resultado.lat);
      const lng = Number(resultado.lon);

      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return null;
      }

      return {
        etiqueta: `${this.formDireccion.tipo_via} ${nombreVia} ${numero}, ${nombreDistrito}`
          .replace(/\s+/g, ' ')
          .trim(),
        tipo_via: this.formDireccion.tipo_via,
        nombre_via: nombreVia,
        numero,
        ubigeo_distrito: this.formDireccion.ubigeo_distrito || '',
        distrito: nombreDistrito,
        lat,
        lng,
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }

  private buscarDireccionCompleta(): void {
    if (this.debounceBusqueda) {
      clearTimeout(this.debounceBusqueda);
    }

    const { nombreVia, numero } = this.obtenerNombreViaYNumero();
    if (nombreVia.length < 3) {
      this.sugerenciasDireccion = [];
      this.buscandoDirecciones = false;
      return;
    }

    const consulta = this.construirConsultaDireccion();
    if (consulta === this.ultimaBusquedaDireccion) return;

    this.buscandoDirecciones = true;
    this.debounceBusqueda = setTimeout(async () => {
      this.ultimaBusquedaDireccion = consulta;

      const numeroIngresado = this.obtenerNombreViaYNumero().numero;
      const distrito = this.distritos.find(
        (item) => item.ubigeo === this.formDireccion.ubigeo_distrito,
      );

      if (numeroIngresado && distrito) {
        const resultadoExacto = await this.geocodificarDireccionConNumero(
          nombreVia,
          numeroIngresado,
        );

        if (resultadoExacto) {
          this.sugerenciasDireccion = [resultadoExacto];
          this.buscandoDirecciones = false;
          this.cdr.markForCheck();
          return;
        }
      }

      this.operadorService.sugerirDirecciones(consulta).subscribe({
        next: (res) => {
          const resultados: DireccionSugerencia[] = res?.data || [];
          const distritoSeleccionado = this.distritos.find(
            (item) => item.ubigeo === this.formDireccion.ubigeo_distrito,
          );

          const normalizarDistrito = (valor: string): string =>
            (valor || '')
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .toLowerCase()
              .trim();

          const nombreDistrito = normalizarDistrito(
            distritoSeleccionado?.nombre_mostrado || '',
          );

          const resultadosDistrito = resultados.filter((item) => {
            if (
              item.ubigeo_distrito &&
              item.ubigeo_distrito === this.formDireccion.ubigeo_distrito
            ) return true;

            const distritoResultado = normalizarDistrito(item.distrito || '');
            return !!nombreDistrito && !!distritoResultado && (
              distritoResultado === nombreDistrito ||
              distritoResultado.includes(nombreDistrito) ||
              nombreDistrito.includes(distritoResultado)
            );
          });

          this.sugerenciasDireccion = resultadosDistrito.slice(0, 8).map((item) => ({
            ...item,
            numero: item.numero || numeroIngresado || '',
            distrito: item.distrito || distritoSeleccionado?.nombre_mostrado || '',
          }));
          this.buscandoDirecciones = false;
          this.cdr.markForCheck();
        },
        error: () => {
          this.sugerenciasDireccion = [];
          this.buscandoDirecciones = false;
          this.cdr.markForCheck();
        },
      });
    }, 350);
  }

  onNombreViaDireccionInput(event: Event): void {
    this.direccionGuardada = false;
    this.errorDireccion = '';
    this.ultimaBusquedaDireccion = '';

    const input = event.target as HTMLInputElement;
    const valor = input.value;

    // No modificar el valor del input ni mover el cursor durante la escritura.
    // El número se extrae solo para sincronizar el campo Número y construir
    // la consulta; el texto visible se limpia al salir del campo.
    this.formDireccion.nombre_via = valor;

    const coincidencia = valor.trim().match(/\s+(\d{1,5}[A-Za-z]?)$/);
    if (coincidencia) {
      this.formDireccion.numero = coincidencia[1];
    }

    this.buscarDireccionCompleta();
  }

  onNombreViaDireccionBlur(): void {
    const texto = (this.formDireccion.nombre_via || '').trim();
    const coincidencia = texto.match(/\s+(\d{1,5}[A-Za-z]?)$/);

    if (coincidencia && coincidencia.index !== undefined) {
      this.formDireccion.nombre_via = texto.slice(0, coincidencia.index).trimEnd();
      this.formDireccion.numero = coincidencia[1];
      this.ultimaBusquedaDireccion = '';
      this.buscarDireccionCompleta();
    }
  }

  onNumeroDireccionInput(): void {
    this.direccionGuardada = false;
    this.errorDireccion = '';
    this.ultimaBusquedaDireccion = '';
    this.buscarDireccionCompleta();
  }

  onCampoDireccionChange(): void {
    this.direccionGuardada = false;
    this.errorDireccion = '';
    this.ultimaBusquedaDireccion = '';
    this.buscarDireccionCompleta();
  }

  private aplicarUbicacionSugerida(
    sugerencia: DireccionSugerencia,
  ): void {
    const lat = Number(sugerencia.lat);
    const lng = Number(sugerencia.lng);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return;
    }

    this.coordenadasDireccion = { lat, lng };

    this.inicializarMapaDireccion();

    this.colocarMarcadorDireccion(lat, lng, false);

    // Leaflet puede calcular mal el tamaño si el contenedor acaba de
    // aparecer o cambiar de tamaño al mostrar el formulario.
    setTimeout(() => {
      this.mapaDireccion?.invalidateSize();
      this.mapaDireccion?.setView(
        [lat, lng],
        Math.max(this.mapaDireccion.getZoom(), 16),
      );
    }, 100);

    this.direccionGuardada = false;
    this.errorDireccion = '';

    this.cotizarNuevaDireccion();

    this.cdr.markForCheck();
  }

  seleccionarSugerenciaDireccion(
    sugerencia: DireccionSugerencia,
  ): void {
    this.formDireccion.tipo_via =
      sugerencia.tipo_via || this.formDireccion.tipo_via;

    this.formDireccion.nombre_via =
      sugerencia.nombre_via || this.formDireccion.nombre_via;

    this.formDireccion.numero = sugerencia.numero || '';

    this.formDireccion.ubigeo_distrito =
      sugerencia.ubigeo_distrito ||
      this.formDireccion.ubigeo_distrito;

    this.sugerenciasDireccion = [];
    this.ultimaBusquedaDireccion = '';

    this.aplicarUbicacionSugerida(sugerencia);
  }

  cargarDistritos(): void {
    if (this.distritos.length > 0) return;

    this.catalogService.getGeography().subscribe({
      next: (deps) => {
        this.distritos = (deps || []).flatMap((d) =>
          d.provincias.flatMap((p) => p.distritos),
        );

        // Si la API devuelve el distrito como nombre y no como ubigeo,
        // resolverlo contra el catálogo para que el select lo muestre.
        if (!this.formDireccion.ubigeo_distrito && this.distritoNombrePendiente) {
          const normalizar = (valor: string) =>
            (valor || '')
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .toLowerCase()
              .trim();
          const nombreBuscado = normalizar(this.distritoNombrePendiente);
          const distritoEncontrado = this.distritos.find(
            (d) => normalizar(d.nombre_mostrado) === nombreBuscado,
          );
          if (distritoEncontrado) {
            this.formDireccion.ubigeo_distrito = distritoEncontrado.ubigeo;
            this.direccionOriginal.ubigeo_distrito = distritoEncontrado.ubigeo;
          }
        }

        if (!this.coordenadasDireccion && this.formDireccion.ubigeo_distrito) {
          this.centrarMapaEnDistrito();
        }

        this.cdr.markForCheck();
      },
      error: () => {},
    });
  }

  onDistritoChange(): void {
    this.direccionGuardada = false;
    this.errorDireccion = '';

    const distrito = this.distritos.find(
      (item) =>
        item.ubigeo === this.formDireccion.ubigeo_distrito,
    );

    if (distrito && this.paquete) {
      this.paquete.destino = distrito.nombre_mostrado;
    }

    this.ultimaBusquedaDireccion = '';

    if (!this.formDireccion.nombre_via.trim()) {
      this.sugerenciasDireccion = [];
      this.buscandoDirecciones = false;
      this.centrarMapaEnDistrito();
    } else {
      this.buscarDireccionCompleta();
    }

    this.cotizarNuevaDireccion();
    this.cdr.markForCheck();
  }

  private centrarMapaEnDistrito(): void {
    const distrito = this.distritos.find(
      (item) => item.ubigeo === this.formDireccion.ubigeo_distrito,
    ) as (District & { lat?: number; lng?: number }) | undefined;

    if (!distrito?.lat || !distrito?.lng) return;

    // Al cambiar el distrito, la vista debe mostrar el distrito completo,
    // no quedarse enfocada en el punto de la dirección anterior.
    if (!this.mapaDireccion) {
      this.inicializarMapaDireccion();
    }

    this.marcadorDireccion?.remove();
    this.marcadorDireccion = undefined;
    this.coordenadasDireccion = null;

    this.mapaDireccion?.setView([distrito.lat, distrito.lng], 15);
    this.mapaDireccion?.invalidateSize();
  }

  cotizarNuevaDireccion(): void {
    const ubigeo = this.formDireccion.ubigeo_distrito;

    if (!ubigeo || !this.paquete) return;

    let peso = 1;

    if (this.paquete.pesoReal) {
      const match = this.paquete.pesoReal.match(/[\d.]+/);

      if (match) {
        peso = parseFloat(match[0]);
      }
    }

    let largo = 10;
    let ancho = 10;
    let alto = 10;

    if (this.paquete.medidas) {
      const partes = this.paquete.medidas
        .split('x')
        .map((s) => parseFloat(s.trim()));

      if (
        partes.length >= 3 &&
        !isNaN(partes[0]) &&
        !isNaN(partes[1]) &&
        !isNaN(partes[2])
      ) {
        largo = partes[0];
        ancho = partes[1];
        alto = partes[2];
      }
    }

    this.operadorService
      .cotizar({
        ubigeo_destino: ubigeo,
        peso_kg: peso,
        largo_cm: largo,
        ancho_cm: ancho,
        alto_cm: alto,
      })
      .subscribe({
        next: (res) => {
          this.nuevoCostoEstimado = parseFloat(res.monto);
          this.cdr.markForCheck();
        },
        error: () => {
          this.nuevoCostoEstimado = null;
          this.cdr.markForCheck();
        },
      });
  }

  guardarCorreccionDireccion(): void {
    this.errorDireccion = '';
    this.mensajeDireccionGuardada = '';

    if (
      !this.coordenadasDireccion ||
      !Number.isFinite(this.coordenadasDireccion.lat) ||
      !Number.isFinite(this.coordenadasDireccion.lng)
    ) {
      this.errorDireccion =
        'Selecciona una sugerencia o marca la ubicación exacta en el mapa antes de guardar.';

      this.cdr.markForCheck();
      return;
    }

    const nombreVia = this.formDireccion.nombre_via.trim();

    const alfanumericos = nombreVia.replace(
      /[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ]/g,
      '',
    );

    if (
      !nombreVia ||
      nombreVia.length < 3 ||
      /^[-_.\s/\\,;#]+$/.test(nombreVia) ||
      alfanumericos.length < 2
    ) {
      this.errorDireccion =
        'Ingresa un nombre de vía o dirección válido (mínimo 3 caracteres).';

      this.cdr.markForCheck();
      return;
    }

    const tieneNumero = !!this.formDireccion.numero?.trim();
    const tieneMzLt =
      !!this.formDireccion.manzana?.trim() ||
      !!this.formDireccion.lote?.trim();

    if (!tieneNumero && !tieneMzLt) {
      this.errorDireccion =
        'Debes ingresar el número o la manzana/lote.';

      this.cdr.markForCheck();
      return;
    }

    const cambio =
      this.formDireccion.tipo_via !==
        this.direccionOriginal.tipo_via ||
      this.formDireccion.nombre_via.trim() !==
        this.direccionOriginal.nombre_via.trim() ||
      (this.formDireccion.numero || '').trim() !==
        (this.direccionOriginal.numero || '').trim() ||
      (this.formDireccion.manzana || '').trim() !==
        (this.direccionOriginal.manzana || '').trim() ||
      (this.formDireccion.lote || '').trim() !==
        (this.direccionOriginal.lote || '').trim() ||
      (this.formDireccion.referencia || '').trim() !==
        (this.direccionOriginal.referencia || '').trim() ||
      (this.formDireccion.ubigeo_distrito || '') !==
        (this.direccionOriginal.ubigeo_distrito || '');

    if (!cambio) {
      this.errorDireccion =
        'Debes corregir al menos un campo de la dirección antes de continuar.';

      this.cdr.markForCheck();
      return;
    }

    this.direccionGuardada = true;

    this.mensajeDireccionGuardada =
      'Dirección actualizada correctamente. Ahora puedes proceder a reasignar el paquete.';

    if (this.paquete) {
      const via = [
        this.formDireccion.tipo_via,
        this.formDireccion.nombre_via.trim(),
      ]
        .filter(Boolean)
        .join(' ');

      const num = this.formDireccion.numero?.trim()
        ? `N° ${this.formDireccion.numero.trim()}`
        : this.formDireccion.manzana?.trim()
          ? `Mz. ${this.formDireccion.manzana.trim()} Lt. ${this.formDireccion.lote?.trim() || ''}`
          : '';

      this.paquete.direccionEntrega = [
        via,
        num,
        this.paquete.destino,
      ]
        .filter(Boolean)
        .join(', ');

      this.paquete.coordenadas = {
        ...this.coordenadasDireccion,
      };

      if (this.formDireccion.referencia?.trim()) {
        this.paquete.referenciaEntrega =
          this.formDireccion.referencia.trim();
      }
    }

    this.cdr.markForCheck();
  }

  solicitarReasignacion(): void {
    if (
      !this.paquete?.id ||
      this.paquete.estado !== 'FALLIDO' ||
      this.cargando ||
      this.reasignando ||
      this.paqueteReintentadoId === this.paquete.id
    ) {
      return;
    }

    if (this.yaReasignado) {
      this.errorReasignacion =
        'Este paquete ya fue reasignado.';

      this.cdr.markForCheck();
      return;
    }

    if (this.esRechazadoPorDestinatario) {
      this.errorReasignacion =
        'Los paquetes rechazados por el destinatario no admiten reasignación.';

      this.cdr.markForCheck();
      return;
    }

    if (
      this.reintentosRestantes !== null &&
      this.reintentosRestantes <= 0
    ) {
      this.errorReasignacion =
        'Este envío ya alcanzó el máximo de 3 reintentos.';

      this.cdr.markForCheck();
      return;
    }

    if (
      this.requiereCorregirDireccion &&
      !this.direccionGuardada
    ) {
      this.errorReasignacion =
        'Debes corregir y guardar la dirección antes de reasignar.';

      const elem = document.querySelector(
        '.card-corregir-direccion',
      );

      if (elem) {
        elem.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        });
      }

      this.cdr.markForCheck();
      return;
    }

    this.errorReasignacion = '';
    this.mostrarModalConfirmacionReasignar = true;

    this.cdr.markForCheck();
  }

  cerrarModalReasignar(): void {
    this.mostrarModalConfirmacionReasignar = false;
    this.cdr.markForCheck();
  }

  confirmarReasignacionDefinitiva(): void {
    this.cerrarModalReasignar();
    this.reasignarPaquete();
  }

  reasignarPaquete(): void {
    const paquete = this.paquete;

    if (
      !paquete?.id ||
      paquete.estado !== 'FALLIDO' ||
      this.cargando ||
      this.reasignando ||
      this.paqueteReintentadoId === paquete.id
    ) {
      return;
    }

    if (this.esRechazadoPorDestinatario) {
      this.errorReasignacion =
        'Los paquetes rechazados por el destinatario no admiten reasignación.';

      this.cdr.markForCheck();
      return;
    }

    if (
      this.requiereCorregirDireccion &&
      !this.direccionGuardada
    ) {
      this.errorReasignacion =
        'Debes corregir y guardar la dirección antes de reasignar.';

      this.cdr.markForCheck();
      return;
    }

    const paqueteId = paquete.id;

    this.reasignando = true;
    this.errorReasignacion = '';
    this.mensajeReasignacion = '';

    const payload: any = {};

    if (
      this.requiereCorregirDireccion ||
      this.direccionGuardada
    ) {
      const dirPayload: any = {
        tipo_via: this.formDireccion.tipo_via,
        nombre_via: this.formDireccion.nombre_via.trim(),
      };

      if (this.formDireccion.ubigeo_distrito) {
        dirPayload.ubigeo_distrito =
          this.formDireccion.ubigeo_distrito;
      }

      if (this.formDireccion.numero?.trim()) {
        dirPayload.numero = this.formDireccion.numero.trim();
      }

      if (this.formDireccion.manzana?.trim()) {
        dirPayload.manzana = this.formDireccion.manzana.trim();
      }

      if (this.formDireccion.lote?.trim()) {
        dirPayload.lote = this.formDireccion.lote.trim();
      }

      if (this.formDireccion.referencia?.trim()) {
        dirPayload.referencia =
          this.formDireccion.referencia.trim();
      }

      if (this.coordenadasDireccion) {
        dirPayload.lat = this.coordenadasDireccion.lat;
        dirPayload.lng = this.coordenadasDireccion.lng;
      }

      payload.direccion = dirPayload;
    }

    this.operadorService
      .reintentarPaquete(paqueteId, payload)
      .pipe(
        finalize(() => {
          this.reasignando = false;
          this.cdr.markForCheck();
        }),
      )
      .subscribe({
        next: (resultado) => {
          this.paqueteReintentadoId = paqueteId;
          this.yaReasignado = true;
          this.reintentoTrackingId =
            resultado.tracking_id ?? null;
          this.requiereCorregirDireccion = false;

          this.mensajeReasignacion =
            `Reintento creado con tracking ${resultado.tracking_id}. Pendiente de despacho.`;

          void this.router.navigate([
            '/operador/consulta-paquetes',
            resultado.id,
          ]);
        },
        error: (err) => {
          this.errorReasignacion =
            err.error?.message ||
            'No se pudo reasignar el paquete. Inténtalo nuevamente.';
        },
      });
  }

  // Modal de evidencia fotográfica

  mostrarModalEvidencia = false;
  cargandoEvidencia = false;
  urlEvidencia: string | null = null;
  urlEvidenciaPreview: string | null = null;

  verEvidencia(): void {
    if (!this.paquete?.id) return;

    this.mostrarModalEvidencia = true;

    if (this.urlEvidencia) return;

    this.cargandoEvidencia = true;

    this.operadorService
      .obtenerEvidencia(this.paquete.id)
      .subscribe({
        next: (blob) => {
          this.cargandoEvidencia = false;

          if (this.urlEvidencia) {
            URL.revokeObjectURL(this.urlEvidencia);
          }

          this.urlEvidencia = URL.createObjectURL(blob);
          this.cdr.markForCheck();
        },
        error: () => {
          this.cargandoEvidencia = false;
          this.cdr.markForCheck();
        },
      });
  }

  cerrarEvidencia(): void {
    this.mostrarModalEvidencia = false;

    if (this.urlEvidencia) {
      URL.revokeObjectURL(this.urlEvidencia);
      this.urlEvidencia = null;
    }

    this.cdr.markForCheck();
  }

  private cargarPaquete(tracking: string): void {
    this.cargando = true;
    this.paquete = null;
    this.errorMensaje = '';
    this.cdr.markForCheck();

    this.operadorService.obtenerPaquete(tracking).subscribe({
      next: (res) => {
        this.cargando = false;

        if (res && (res.tracking_id || res.id)) {
          const dir = res.direccion;
          let dirTexto = '';

          if (typeof dir === 'string') {
            dirTexto = dir;
          } else if (dir) {
            const via = [
              dir.tipo_via,
              dir.nombre_via,
            ]
              .filter(Boolean)
              .join(' ');

            const num = dir.numero
              ? `N° ${dir.numero}`
              : dir.manzana
                ? `Mz. ${dir.manzana} Lt. ${dir.lote}`
                : '';

            dirTexto = [
              via,
              num,
              dir.distrito,
            ]
              .filter(Boolean)
              .join(', ');
          }

          this.direccionGuardada = false;
          this.mensajeDireccionGuardada = '';
          this.errorDireccion = '';

          this.reintentosRestantes =
            res.reintentos_restantes !== undefined
              ? res.reintentos_restantes
              : null;

          if (
            res.direccion &&
            typeof res.direccion === 'object'
          ) {
            const ubigeoDistrito =
              res.direccion.ubigeo_distrito ||
              res.ubigeo_destino ||
              res.destino?.ubigeo ||
              res.zona_destino?.ubigeo ||
              '';

            this.distritoNombrePendiente =
              res.direccion.distrito ||
              res.destino?.nombre ||
              res.zona_destino?.nombre ||
              (typeof res.destino === 'string' ? res.destino : '') ||
              '';

            this.formDireccion = {
              tipo_via: res.direccion.tipo_via || 'Av.',
              nombre_via: res.direccion.nombre_via || '',
              numero: res.direccion.numero || '',
              manzana: res.direccion.manzana || '',
              lote: res.direccion.lote || '',
              referencia: res.direccion.referencia || '',
              ubigeo_distrito: ubigeoDistrito,
            };

            this.direccionOriginal = {
              ...this.formDireccion,
            };

            // Cargar el catálogo desde el inicio, no esperar al focus del select.
            this.cargarDistritos();
          }

          const latInicial = Number(
            res.direccion?.lat ??
              res.direccion?.coordenadas?.lat,
          );

          const lngInicial = Number(
            res.direccion?.lng ??
              res.direccion?.coordenadas?.lng,
          );

          this.coordenadasDireccion =
            Number.isFinite(latInicial) &&
            Number.isFinite(lngInicial) &&
            (latInicial !== 0 || lngInicial !== 0)
              ? {
                  lat: latInicial,
                  lng: lngInicial,
                }
              : null;

          const estadoCodigo = (
            res.estado?.codigo ||
            res.estado ||
            'EN_ALMACEN'
          )
            .replace(/_/g, ' ')
            .toUpperCase() as EstadoPaquete;

          let fechaIngresoStr = '-';
          let horaIngresoStr = '-';
          let fechaEstimadaEntregaStr = '-';

          if (res.fecha_ingreso) {
            const d = new Date(res.fecha_ingreso);

            fechaIngresoStr = !isNaN(d.getTime())
              ? d.toLocaleDateString('es-PE')
              : res.fecha_ingreso;

            horaIngresoStr = !isNaN(d.getTime())
              ? d.toLocaleTimeString('es-PE', {
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : '';

            if (!isNaN(d.getTime())) {
              const estimada = new Date(d);
              estimada.setDate(estimada.getDate() + 2);

              fechaEstimadaEntregaStr =
                estimada.toLocaleDateString('es-PE');
            }
          }

          let conductorNombre =
            res.lote?.conductor?.nombres ||
            res.conductor?.nombres ||
            '';

          let conductorPlaca =
            res.lote?.conductor?.placa ||
            res.conductor?.placa ||
            '';

          let fechaAsignacionStr = '';
          let horaAsignacionStr = '';
          let fechaRutaStr = '';
          let horaRutaStr = '';
          let fechaEntregaStr = '';
          let comentarioEntregaStr = '';
          let motivoFalloStr = '';
          let motivoFalloCodigo = '';
          let observacionConductorStr = '';
          let operadorNombre = '';
          let tieneEvidencia = false;

          if (Array.isArray(res.historial)) {
            for (const h of res.historial) {
              const d = h.fecha ? new Date(h.fecha) : null;

              const fStr =
                d && !isNaN(d.getTime())
                  ? d.toLocaleDateString('es-PE')
                  : h.fecha || '';

              const hStr =
                d && !isNaN(d.getTime())
                  ? d.toLocaleTimeString('es-PE', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : '';

              if (h.estado_nuevo === 'ASIGNADO') {
                fechaAsignacionStr = fStr;
                horaAsignacionStr = hStr;
                operadorNombre = h.usuario?.nombres || '';
              } else if (h.estado_nuevo === 'EN_RUTA') {
                fechaRutaStr = fStr;
                horaRutaStr = hStr;

                if (!conductorNombre && h.usuario?.nombres) {
                  conductorNombre = h.usuario.nombres;
                }
              } else if (h.estado_nuevo === 'ENTREGADO') {
                fechaEntregaStr = fStr;
                comentarioEntregaStr = h.comentario || '';
                tieneEvidencia = !!h.tiene_evidencia;
              } else if (h.estado_nuevo === 'FALLIDO') {
                if (h.motivo_fallo) {
                  if (typeof h.motivo_fallo === 'object') {
                    motivoFalloCodigo =
                      h.motivo_fallo.codigo ||
                      motivoFalloCodigo;

                    motivoFalloStr = h.motivo_fallo.detalle
                      ? `${h.motivo_fallo.nombre || 'Otros'}: ${h.motivo_fallo.detalle}`
                      : h.motivo_fallo.nombre ||
                        h.motivo_fallo.descripcion ||
                        h.motivo_fallo.codigo ||
                        'Cliente ausente';
                  } else {
                    motivoFalloStr = String(h.motivo_fallo);
                  }
                }

                observacionConductorStr = h.comentario || '';
              }
            }
          }

          if (!motivoFalloStr && res.motivo_fallo) {
            if (typeof res.motivo_fallo === 'object') {
              motivoFalloCodigo =
                res.motivo_fallo.codigo ||
                motivoFalloCodigo;

              motivoFalloStr = res.motivo_fallo.detalle
                ? `${res.motivo_fallo.nombre || 'Otros'}: ${res.motivo_fallo.detalle}`
                : res.motivo_fallo.nombre ||
                  res.motivo_fallo.descripcion ||
                  res.motivo_fallo.codigo ||
                  'Cliente ausente';
            } else {
              motivoFalloStr = String(res.motivo_fallo);
            }
          }

          this.motivoFalloCodigo = motivoFalloCodigo;
          this.requiereCorregirDireccion =
            !!res.requiere_corregir_direccion;
          this.yaReasignado = !!res.ya_reasignado;
          this.reintentoTrackingId =
            res.reintento_tracking_id ?? null;

          if (tieneEvidencia && res.id) {
            this.operadorService
              .obtenerEvidencia(res.id)
              .subscribe({
                next: (blob) => {
                  if (this.urlEvidenciaPreview) {
                    URL.revokeObjectURL(
                      this.urlEvidenciaPreview,
                    );
                  }

                  this.urlEvidenciaPreview =
                    URL.createObjectURL(blob);

                  this.cdr.markForCheck();
                },
                error: () => {},
              });
          }

          const largo = Number(
            res.medidas?.largo_cm || 0,
          );
          const ancho = Number(
            res.medidas?.ancho_cm || 0,
          );
          const alto = Number(
            res.medidas?.alto_cm || 0,
          );

          const pesoVolStr =
            largo > 0 && ancho > 0 && alto > 0
              ? `${(
                  (largo * ancho * alto) /
                  5000
                ).toFixed(2)} kg`
              : '1.32 kg';

          const enAlmacen =
            estadoCodigo === 'EN ALMACEN' ||
            !conductorNombre;

          const conductorFinal = enAlmacen
            ? 'Por asignar'
            : conductorNombre;

          const placaFinal = enAlmacen
            ? '-'
            : conductorPlaca || '-';

          this.paquete = {
            id: res.id,
            tracking: res.tracking_id || tracking,

            remitente:
              res.remitente?.nombres || 'Cliente Riva',
            correoRemitente:
              res.remitente?.correo || '-',
            documentoRemitente: res.remitente
              ? `${res.remitente.tipo_documento || 'DNI'} ${res.remitente.numero_documento || ''}`
              : '-',
            celularRemitente:
              res.remitente?.celular || '-',

            destinatario:
              res.destinatario?.nombres || 'Destinatario',
            correoDestinatario:
              res.destinatario?.correo || '-',
            documentoDestinatario:
              res.destinatario?.dni || '-',
            celularDestinatario:
              res.destinatario?.celular || '-',

            destino:
              res.direccion?.distrito ||
              (typeof res.destino === 'string'
                ? res.destino
                : 'Lima'),

            estado: estadoCodigo,
            lote:
              res.lote?.codigo ||
              (res.id_lote ? `L-${res.id_lote}` : '-'),

            fechaIngreso: fechaIngresoStr,
            fechaEstimadaEntrega: fechaEstimadaEntregaStr,
            horaIngreso: horaIngresoStr,

            direccionEntrega: dirTexto || '-',
            referenciaEntrega:
              res.direccion?.referencia || '-',

            coordenadas:
              res.direccion?.coordenadas ||
              (res.direccion?.lat
                ? {
                    lat: res.direccion.lat,
                    lng: res.direccion.lng,
                  }
                : undefined),

            pesoReal: res.medidas?.peso_kg
              ? `${res.medidas.peso_kg} kg`
              : res.peso_kg
                ? `${res.peso_kg} kg`
                : '-',

            pesoFacturable: res.medidas?.peso_kg
              ? `${res.medidas.peso_kg} kg`
              : res.peso_kg
                ? `${res.peso_kg} kg`
                : '-',

            medidas: res.medidas
              ? `${res.medidas.largo_cm} x ${res.medidas.ancho_cm} x ${res.medidas.alto_cm} cm`
              : '-',

            pesoVolumetrico: pesoVolStr,
            factorZona: res.factor || '1.0',

            costo: res.costo_estimado
              ? `S/ ${Number(res.costo_estimado).toFixed(2)}`
              : 'S/ 0.00',

            zonaLote:
              res.lote?.zona ||
              res.zona_destino?.nombre ||
              'Zona Norte',

            vehiculo:
              res.vehiculo?.nombre ||
              res.lote?.vehiculo ||
              'Motorizado',

            conductor: conductorFinal,
            placa: placaFinal,

            fechaAsignacion: fechaAsignacionStr,
            horaAsignacion: horaAsignacionStr,
            operador: operadorNombre,
            fechaRuta: fechaRutaStr,
            horaRuta: horaRutaStr,
            fechaEntrega: fechaEntregaStr,
            comentarioEntrega: comentarioEntregaStr,
            motivoFallo: motivoFalloStr,
            observacionConductor: observacionConductorStr,
            tieneEvidencia,
            historial: res.historial || [],
          };

          if (this.requiereCorregirDireccion) {
            setTimeout(() => {
              this.inicializarMapaDireccion();
              this.mapaDireccion?.invalidateSize();
            }, 100);
          }
        } else {
          this.paquete = null;
          this.errorMensaje =
            'No se encontró el paquete solicitado.';
        }

        this.cdr.markForCheck();
      },
      error: (err) => {
        this.cargando = false;
        this.paquete = null;

        this.errorMensaje =
          err.error?.message ||
          'Error al obtener el detalle del paquete.';

        this.cdr.markForCheck();
      },
    });
  }
}
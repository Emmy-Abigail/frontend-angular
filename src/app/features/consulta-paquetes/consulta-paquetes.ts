
import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { OperadorService } from '../../core/services/operador.service';

type EstadoPaquete =
  | 'EN RUTA'
  | 'EN ALMACEN'
  | 'ENTREGADO'
  | 'ASIGNADO'
  | 'FALLIDO';

interface PaqueteConsulta {
  id?: number;
  tracking: string;
  remitente: string;
  destinatario: string;
  destino: string;
  estado: EstadoPaquete;
  lote: string;
  fechaIngreso: string;
  horaIngreso: string;
}

@Component({
  selector: 'app-consulta-paquetes',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './consulta-paquetes.html',
  styleUrl: './consulta-paquetes.css',
})
export class ConsultaPaquetes {
  private readonly router = inject(Router);
  private readonly operadorService = inject(OperadorService);
  private readonly cdr = inject(ChangeDetectorRef);

  busqueda = '';
  estadoSeleccionado = 'TODOS';
  fechaDesde = '';
  fechaHasta = '';

  paginaActual = 1;
  readonly elementosPorPagina = 4;

  paqueteSeleccionado: PaqueteConsulta | null = null;
  ultimaActualizacion = new Date();

  paquetes: PaqueteConsulta[] = [];
  cargando = false;
  mensajeError = '';
  totalItems = 0;
  totalPaginasServidor = 1;

  private readonly cacheRemitentes = new Map<number | string, string>();

  constructor() {
    this.cargarPaquetes();
  }

  cargarPaquetes(): void {
    this.cargando = true;
    this.mensajeError = '';

    this.operadorService.listarPaquetes({
      q: this.busqueda || undefined,
      estado: this.estadoSeleccionado !== 'TODOS' ? this.estadoSeleccionado : undefined,
      desde: this.fechaDesde || undefined,
      hasta: this.fechaHasta || undefined,
      page: this.paginaActual,
      per_page: this.elementosPorPagina,
    }).subscribe({
      next: (res) => {
        this.cargando = false;

        const items = res?.data ?? [];

        if (res?.meta) {
          this.totalPaginasServidor = res.meta.total_pages || 1;
          this.totalItems = res.meta.total || 0;
        } else {
          this.totalPaginasServidor = 1;
          this.totalItems = items.length;
        }

        this.paquetes = items.map((pkg: any) => {
          let fechaStr = '-';
          let horaStr = '-';

          if (pkg.fecha_ingreso) {
            const d = new Date(pkg.fecha_ingreso);

            fechaStr = !isNaN(d.getTime())
              ? d.toLocaleDateString('es-PE')
              : pkg.fecha_ingreso;

            horaStr = !isNaN(d.getTime())
              ? d.toLocaleTimeString('es-PE', {
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : '';
          }

          const estadoCodigo = (
            pkg.estado?.codigo || pkg.estado || 'EN_ALMACEN'
          )
            .replace(/_/g, ' ')
            .toUpperCase() as EstadoPaquete;

          const destNombre = typeof pkg.destinatario === 'string'
            ? pkg.destinatario
            : (pkg.destinatario?.nombres || '-');

          let remitNombre = typeof pkg.remitente === 'string' && pkg.remitente !== '-'
            ? pkg.remitente
            : (
                pkg.remitente?.nombres ||
                pkg.remitente?.nombres_razon_social ||
                pkg.remitente?.razon_social ||
                pkg.remitente?.nombre ||
                pkg.remitente_nombres ||
                pkg.remitente_nombre ||
                '-'
              );

          const cacheKey = pkg.id ?? pkg.tracking_id ?? pkg.tracking;

          if (remitNombre === '-' && cacheKey && this.cacheRemitentes.has(cacheKey)) {
            remitNombre = this.cacheRemitentes.get(cacheKey)!;
          }

          const distritoNombre = pkg.destino?.distrito ||
            (typeof pkg.destino === 'string' ? pkg.destino : '-');

          // Si el listado no devolvió remitente, enriquecer con el detalle.
          if (remitNombre === '-' && pkg.id) {
            this.operadorService.obtenerPaquete(pkg.id).subscribe({
              next: (detalle) => {
                const nombreDetalle =
                  detalle?.remitente?.nombres ||
                  detalle?.remitente?.nombres_razon_social ||
                  detalle?.remitente?.razon_social ||
                  detalle?.remitente?.nombre ||
                  '';

                if (nombreDetalle) {
                  this.cacheRemitentes.set(cacheKey, nombreDetalle);

                  const encontrado = this.paquetes.find(
                    p =>
                      p.id === pkg.id ||
                      p.tracking === (pkg.tracking_id || pkg.tracking)
                  );

                  if (encontrado) {
                    encontrado.remitente = nombreDetalle;
                    this.cdr.markForCheck();
                  }
                }
              },
              error: () => {},
            });
          }

          return {
            id: pkg.id,
            tracking: pkg.tracking_id || pkg.tracking,
            remitente: remitNombre,
            destinatario: destNombre,
            destino: distritoNombre,
            estado: estadoCodigo,
            lote: pkg.id_lote ? `L-${pkg.id_lote}` : (pkg.lote?.codigo || '-'),
            fechaIngreso: fechaStr,
            horaIngreso: horaStr,
          };
        });

        this.cdr.markForCheck();
      },
      error: (err) => {
        this.cargando = false;
        this.paquetes = [];
        this.mensajeError =
          err.error?.message || 'Error al consultar paquetes del servidor.';
        this.cdr.markForCheck();
      },
    });
  }

  get paquetesFiltrados(): PaqueteConsulta[] {
    const texto = this.busqueda.trim().toLowerCase();

    return this.paquetes.filter((paquete) => {
      const coincideBusqueda =
        !texto ||
        paquete.tracking.toLowerCase().includes(texto) ||
        paquete.remitente.toLowerCase().includes(texto) ||
        paquete.destinatario.toLowerCase().includes(texto) ||
        paquete.destino.toLowerCase().includes(texto);

      const estadoFiltroNorm = this.estadoSeleccionado.replace(/\s+/g, '_').toUpperCase();
      const estadoPaqueteNorm = paquete.estado.replace(/\s+/g, '_').toUpperCase();

      const coincideEstado =
        this.estadoSeleccionado === 'TODOS' ||
        estadoPaqueteNorm === estadoFiltroNorm;

      const coincideDesde =
        !this.fechaDesde || paquete.fechaIngreso >= this.fechaDesde;

      const coincideHasta =
        !this.fechaHasta || paquete.fechaIngreso <= this.fechaHasta;

      return (
        coincideBusqueda &&
        coincideEstado &&
        coincideDesde &&
        coincideHasta
      );
    });
  }

  get totalPaginas(): number {
    return Math.max(1, this.totalPaginasServidor);
  }

  get paquetesVisibles(): PaqueteConsulta[] {
    return this.paquetes;
  }

  // Máximo cinco botones numéricos, incluyendo siempre la última página.
  get paginas(): number[] {
    const total = this.totalPaginas;

    if (total <= 5) {
      return Array.from({ length: total }, (_, i) => i + 1);
    }

    if (this.paginaActual <= 3) {
      return [1, 2, 3, 4, total];
    }

    if (this.paginaActual >= total - 2) {
      return [
        total - 4,
        total - 3,
        total - 2,
        total - 1,
        total,
      ];
    }

    return [
      this.paginaActual - 1,
      this.paginaActual,
      this.paginaActual + 1,
      this.paginaActual + 2,
      total,
    ];
  }

  get mostrarElipsis(): boolean {
    if (this.totalPaginas <= 5) {
      return false;
    }

    return this.paginaActual < this.totalPaginas - 2;
  }

  get totalRegistros(): number {
    return this.totalItems || this.paquetes.length;
  }

  cambiarFiltro(): void {
    this.paginaActual = 1;
    this.cargarPaquetes();
  }

  actualizar(): void {
    this.paginaActual = 1;
    this.cargarPaquetes();
    this.ultimaActualizacion = new Date();
  }

  cambiarPagina(pagina: number): void {
    if (
      pagina >= 1 &&
      pagina <= this.totalPaginas &&
      pagina !== this.paginaActual
    ) {
      this.paginaActual = pagina;
      this.cargarPaquetes();
    }
  }

  verDetalle(paquete: PaqueteConsulta): void {
    this.router.navigate([
      '/operador/consulta-paquetes',
      paquete.id || paquete.tracking,
    ]);
  }

  cerrarDetalle(): void {
    this.paqueteSeleccionado = null;
  }

  formatearFecha(fecha: string): string {
    const [anio, mes, dia] = fecha.split('-');

    if (!anio || !mes || !dia) {
      return fecha;
    }

    return `${dia}/${mes}`;
  }
}

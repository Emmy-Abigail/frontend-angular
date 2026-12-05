import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, inject, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Sede } from '../../../core/models/catalog.models';
import { UserListItem } from '../../../core/models/user.models';
import { CatalogService } from '../../../core/services/catalog.service';
import { UserService } from '../../../core/services/user.service';

@Component({
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  selector: 'app-lista-usuarios',
  styleUrl: './lista-usuarios.css',
  templateUrl: './lista-usuarios.html',
})
export class ListaUsuarios implements OnInit {
  private userService = inject(UserService);
  private catalogService = inject(CatalogService);
  private cdr = inject(ChangeDetectorRef);

  usuarios: UserListItem[] = [];
  sedes: Sede[] = [];
  cargando = false;
  cambiandoEstadoId: number | null = null;
  mensaje = '';

  filtroRol: string = 'Todos';
  filtroEstado: string = 'Todos';

  usuarioConfirmarEstado: {
    user: UserListItem;
    accion: 'activar' | 'desactivar';
  } | null = null;

  avisoError: {
    titulo: string;
    descripcion: string;
  } | null = null;

  ngOnInit(): void {
    this.cargarSedes();
    this.cargarUsuarios();
  }

  cargarSedes(): void {
    this.catalogService.getSedes().subscribe({
      next: (sedes) => {
        this.sedes = sedes;
        this.cdr.markForCheck();
      },
      error: () => {},
    });
  }

  cargarUsuarios(): void {
    this.cargando = true;
    this.mensaje = '';
    this.cdr.markForCheck();

    const rolParam = this.filtroRol === 'Todos' ? undefined : this.filtroRol;

    this.userService.getUsers(rolParam).subscribe({
      next: (data) => {
        this.cargando = false;
        const personal = (data || []).filter(
          (u) => u.rol !== 'ADMINISTRADOR'
        );
        this.usuarios = personal;
        this.cdr.markForCheck();
      },
      error: () => {
        this.cargando = false;
        this.usuarios = [];
        this.mensaje = 'Error al cargar usuarios desde el servidor.';
        this.cdr.markForCheck();
      },
    });
  }

  get usuariosFiltrados(): UserListItem[] {
    return this.usuarios.filter((u) => {
      if (this.filtroRol !== 'Todos' && u.rol !== this.filtroRol) {
        return false;
      }

      if (this.filtroEstado === 'Activo' && !u.activo) {
        return false;
      }

      if (this.filtroEstado === 'Inactivo' && u.activo) {
        return false;
      }

      return true;
    });
  }

  solicitarCambioEstado(user: UserListItem): void {
    this.usuarioConfirmarEstado = {
      user,
      accion: user.activo ? 'desactivar' : 'activar',
    };
    this.cdr.markForCheck();
  }

  cerrarModalConfirmacion(): void {
    this.usuarioConfirmarEstado = null;
    this.cdr.markForCheck();
  }

  confirmarAccionEstado(): void {
    if (!this.usuarioConfirmarEstado) return;

    const { user, accion } = this.usuarioConfirmarEstado;
    this.usuarioConfirmarEstado = null;

    this.ejecutarCambioEstado(user, accion === 'activar');
    this.cdr.markForCheck();
  }

  cerrarAvisoError(): void {
    this.avisoError = null;
    this.cdr.markForCheck();
  }

  private ejecutarCambioEstado(
    user: UserListItem,
    nuevoEstado: boolean
  ): void {
    this.cambiandoEstadoId = user.id;
    this.cdr.markForCheck();

    this.userService.changeUserStatus(user.id, nuevoEstado).subscribe({
      next: (res) => {
        user.activo = res.activo;
        this.cambiandoEstadoId = null;
        this.cdr.markForCheck();
      },
      error: (err) => {
        this.cambiandoEstadoId = null;

        const detalleError = this.obtenerDetalleError(err);
        const errorPorLotes =
          user.rol === 'CONDUCTOR' &&
          !nuevoEstado &&
          /lote|asignad/.test(detalleError);

        if (errorPorLotes) {
          this.avisoError = {
            titulo: 'No se pudo desactivar al usuario',
            descripcion: 'Este conductor tiene lotes asignados.',
          };
        } else {
          this.avisoError = {
            titulo: 'No se pudo cambiar el estado del usuario',
            descripcion:
              'Ocurrió un error al procesar la solicitud. Inténtalo nuevamente.',
          };
        }

        this.cdr.markForCheck();
      },
    });
  }

  private obtenerDetalleError(err: any): string {
    const contenido = err?.error;

    const texto =
      typeof contenido === 'string'
        ? contenido
        : JSON.stringify(contenido || {});

    return `${texto} ${err?.message || ''}`
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }
}
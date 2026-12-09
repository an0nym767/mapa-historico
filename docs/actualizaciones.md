# Cómo traer los cambios que prepara Claude

Claude no tiene acceso directo a GitHub, así que trabaja sobre una copia de los dos repositorios y entrega los cambios como archivos `.bundle`. Un bundle es un paquete de git con los commits tal cual, con su historial y sus mensajes: git lo trata como si fuera otro repositorio del que traer cambios.

## La primera vez

1. Crea en github.com dos repositorios vacíos, sin README, sin licencia y sin .gitignore:
   - `mapa-historico`, público.
   - `mapa-historico-datos`, privado.
2. Descarga `mapa-historico.bundle` y `mapa-historico-datos.bundle` en una misma carpeta.
3. Abre una terminal en esa carpeta y ejecuta esto, con tu usuario de GitHub en lugar de `TU_USUARIO`:

       git clone mapa-historico.bundle mapa-historico
       cd mapa-historico
       git remote set-url origin https://github.com/TU_USUARIO/mapa-historico.git
       git push -u origin main
       cd ..

       git clone mapa-historico-datos.bundle mapa-historico-datos
       cd mapa-historico-datos
       git remote set-url origin https://github.com/TU_USUARIO/mapa-historico-datos.git
       git push -u origin main

La primera vez que hagas `push` desde un equipo, git te pedirá iniciar sesión en GitHub. En Windows, Git for Windows abre el navegador para hacerlo. En Linux, lo más sencillo es instalar GitHub CLI y ejecutar `gh auth login` una vez.

## Cada actualización

Descarga el nuevo `.bundle` y, en la carpeta del repositorio al que corresponde:

    git pull RUTA/DEL/ARCHIVO.bundle main
    git push

## Si Claude necesita tu copia

Los archivos de trabajo de Claude duran unas semanas, y tu repositorio de datos cambia cada vez que aplicas un paquete. Antes de que Claude cambie la estructura del repositorio de datos, o si ha perdido su copia, crea un bundle y súbelo al chat:

    cd mapa-historico-datos
    git bundle create datos.bundle main

Del repositorio de la app no hace falta: es público y Claude puede leerlo directamente.

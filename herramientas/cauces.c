/*
 * Hacia dónde corre el agua en una rejilla de alturas, para los ríos de la
 * prehistoria (herramientas/importar_aguas.py).
 *
 * Es el «Priority-Flood + ε» de Barnes, Lehman y Mulla (2014): desde las
 * celdas de salida (la costa más baja de la prehistoria), se va inundando la
 * rejilla de la más baja a la más alta; cada celda que se alcanza desagua en
 * la celda desde la que se alcanzó. Las depresiones se rellenan (su fondo
 * pasa a estar un poco, ε, por encima de su salida), así que todo el
 * dominio desagua en alguna salida, aunque haya hoyas por el camino.
 *
 * Uso (lo llama importar_aguas.py):
 *     cauces FILAS COLUMNAS altura.i16 dominio.u8 salidas.u8 salida.i32
 * altura: enteros de 16 bits (m); dominio y salidas: un byte por celda (1 =
 * sí); salida: para cada celda, el índice de la celda en la que desagua, -2
 * si es una salida y -1 si está fuera del dominio. Las filas van de norte a
 * sur y la rejilla da la vuelta al mundo en longitud.
 *
 * Compilar: gcc -O3 -o cauces herramientas/cauces.c
 */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

typedef struct { float z; int32_t i; } Nodo;

static Nodo *monton;   /* montículo binario: la celda más baja arriba */
static size_t cuantos;

static void meter(float z, int32_t i) {
  size_t k = cuantos++;
  while (k) {
    size_t padre = (k - 1) / 2;
    if (monton[padre].z <= z) break;
    monton[k] = monton[padre];
    k = padre;
  }
  monton[k].z = z;
  monton[k].i = i;
}

static Nodo sacar(void) {
  Nodo arriba = monton[0], ultimo = monton[--cuantos];
  size_t k = 0;
  for (;;) {
    size_t a = 2 * k + 1, b = a + 1, menor = k;
    float zm = ultimo.z;
    if (a < cuantos && monton[a].z < zm) { menor = a; zm = monton[a].z; }
    if (b < cuantos && monton[b].z < zm) menor = b;
    if (menor == k) break;
    monton[k] = monton[menor];
    k = menor;
  }
  monton[k] = ultimo;
  return arriba;
}

static void *leer(const char *ruta, size_t bytes) {
  void *datos = malloc(bytes);
  FILE *f = fopen(ruta, "rb");
  if (!datos || !f || fread(datos, 1, bytes, f) != bytes) {
    fprintf(stderr, "cauces: no se pudo leer %s\n", ruta);
    exit(1);
  }
  fclose(f);
  return datos;
}

int main(int argc, char **argv) {
  if (argc != 7) {
    fprintf(stderr, "uso: cauces FILAS COLUMNAS altura.i16 dominio.u8 salidas.u8 salida.i32\n");
    return 2;
  }
  const int filas = atoi(argv[1]), columnas = atoi(argv[2]);
  const size_t n = (size_t)filas * columnas;
  int16_t *altura = leer(argv[3], n * sizeof(int16_t));
  uint8_t *dominio = leer(argv[4], n), *salidas = leer(argv[5], n);
  int32_t *destino = malloc(n * sizeof(int32_t));
  size_t en_dominio = 0;
  for (size_t i = 0; i < n; i++) {
    destino[i] = -1;
    en_dominio += dominio[i] != 0;
  }
  monton = malloc((en_dominio + 1) * sizeof(Nodo));
  if (!destino || !monton) {
    fprintf(stderr, "cauces: sin memoria\n");
    return 1;
  }
  for (size_t i = 0; i < n; i++) {
    if (dominio[i] && salidas[i]) {
      destino[i] = -2;
      meter(altura[i], (int32_t)i);
    }
  }
  const float EPSILON = 1e-3f;
  while (cuantos) {
    Nodo c = sacar();
    const int fila = c.i / columnas, columna = c.i % columnas;
    for (int df = -1; df <= 1; df++) {
      const int f = fila + df;
      if (f < 0 || f >= filas) continue;
      for (int dc = -1; dc <= 1; dc++) {
        if (!df && !dc) continue;
        const int32_t j = (int32_t)((size_t)f * columnas + (columna + dc + columnas) % columnas);
        if (!dominio[j] || destino[j] != -1) continue;
        float z = altura[j];
        if (z < c.z + EPSILON) z = c.z + EPSILON; /* en una hoya o un llano: un poco más alto que de donde viene */
        destino[j] = c.i;
        meter(z, j);
      }
    }
  }
  FILE *f = fopen(argv[6], "wb");
  if (!f || fwrite(destino, sizeof(int32_t), n, f) != n) {
    fprintf(stderr, "cauces: no se pudo escribir %s\n", argv[6]);
    return 1;
  }
  fclose(f);
  return 0;
}

/*
 * Lo que más se repite de coser_fronteras.py, que lo compila (gcc -O3) y lo
 * llama con ctypes. Todo trabaja sobre una rejilla de Mercator en la que cada
 * píxel tiene un valor: un estado (0, 1, 2…), tierra sin estado (-1) o mar
 * (-2). Los píxeles van por filas, de norte a sur y de oeste a este.
 */
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>

static int por_x(const void *a, const void *b) {
  float x = *(const float *)a, y = *(const float *)b;
  return (x > y) - (x < y);
}

/*
 * Pone el valor v en los píxeles cuyo centro cae dentro de un polígono (o
 * varios: regla par-impar). xy: vértices de todos los anillos, en píxeles;
 * fin[i]: dónde acaba el anillo i. (x0, y0): la esquina de la ventana.
 */
void pintar(int16_t *r, int32_t W, int32_t H, int32_t x0, int32_t y0, const double *xy, const int64_t *fin, int32_t n, int16_t v) {
  int32_t *cuantos = calloc((size_t)H + 1, sizeof(int32_t));
  for (int paso = 0; paso < 2; paso++) {
    static __thread float *cruces; static __thread int64_t cabe;
    int64_t *inicio = NULL;
    if (paso) {
      inicio = malloc(((size_t)H + 1) * sizeof(int64_t));
      inicio[0] = 0;
      for (int32_t y = 0; y < H; y++) inicio[y + 1] = inicio[y] + cuantos[y];
      if (inicio[H] > cabe) { cabe = inicio[H] * 2; cruces = realloc(cruces, (size_t)cabe * sizeof(float)); }
      memset(cuantos, 0, ((size_t)H + 1) * sizeof(int32_t));
    }
    int64_t a = 0;
    for (int32_t i = 0; i < n; i++) {
      for (int64_t k = a; k + 1 < fin[i]; k++) {
        double xa = xy[2 * k] - x0, ya = xy[2 * k + 1] - y0 - 0.5, xb = xy[2 * k + 2] - x0, yb = xy[2 * k + 3] - y0 - 0.5;
        if (ya == yb) continue;
        if (ya > yb) { double t = ya; ya = yb; yb = t; t = xa; xa = xb; xb = t; }
        int32_t p = (int32_t)ceil(fmax(ya, 0)), q = (int32_t)ceil(fmin(yb, H)) - 1; /* filas con ya <= y < yb */
        for (int32_t y = p; y <= q; y++) {
          if (paso) cruces[inicio[y] + cuantos[y]] = (float)(xa + (y - ya) * (xb - xa) / (yb - ya));
          cuantos[y]++;
        }
      }
      a = fin[i];
    }
    if (paso) {
      for (int32_t y = 0; y < H; y++) {
        int32_t c = cuantos[y];
        float *f = cruces + inicio[y];
        if (c > 1) qsort(f, c, sizeof(float), por_x);
        for (int32_t k = 0; k + 1 < c; k += 2) {
          int32_t p = (int32_t)ceilf(fmaxf(f[k] - 0.5f, 0)), q = (int32_t)ceilf(fminf(f[k + 1] - 0.5f, (float)W)) - 1;
          int16_t *fila = r + (size_t)y * W;
          for (int32_t x = p; x <= q; x++) fila[x] = v;
        }
      }
      free(inicio);
    }
  }
  free(cuantos);
}

/*
 * Distancia euclídea (al cuadrado, en píxeles) de cada píxel al más cercano
 * con fuente != 0, y cuál es (su índice, o -1 si no hay ninguno). Exacta:
 * primero por columnas y luego la envolvente de parábolas de cada fila.
 */
void distancias(const uint8_t *fuente, int32_t W, int32_t H, float *d2, int32_t *cual) {
  const int32_t LEJOS = 1 << 20;
  int32_t *fila_de = malloc((size_t)W * H * sizeof(int32_t)); /* fila de la fuente más cercana en su columna */
  for (int32_t y = 0; y < H; y++) {
    int32_t *f = fila_de + (size_t)y * W, *antes = f - W;
    const uint8_t *s = fuente + (size_t)y * W;
    for (int32_t x = 0; x < W; x++) f[x] = s[x] ? y : y ? antes[x] : -LEJOS;
  }
  for (int32_t y = H - 2; y >= 0; y--) {
    int32_t *f = fila_de + (size_t)y * W, *sig = f + W;
    for (int32_t x = 0; x < W; x++) if (sig[x] > y && sig[x] - y < y - f[x]) f[x] = sig[x];
  }
  int32_t *v = malloc((size_t)W * sizeof(int32_t));
  double *z = malloc(((size_t)W + 1) * sizeof(double));
  for (int32_t y = 0; y < H; y++) {
    int32_t *f = fila_de + (size_t)y * W, k = -1;
    for (int32_t x = 0; x < W; x++) {
      if (f[x] < 0) continue;
      double g = (double)(y - f[x]) * (y - f[x]) + (double)x * x, s = -INFINITY;
      while (k >= 0) {
        double h = y - f[v[k]];
        s = (g - h * h - (double)v[k] * v[k]) / (2.0 * (x - v[k]));
        if (s > z[k]) break;
        k--;
      }
      if (k < 0) s = -INFINITY;
      v[++k] = x; z[k] = s; z[k + 1] = INFINITY;
    }
    float *d = d2 + (size_t)y * W;
    int32_t *c = cual ? cual + (size_t)y * W : NULL;
    if (k < 0) {
      for (int32_t x = 0; x < W; x++) { d[x] = 1e12f; if (c) c[x] = -1; }
      continue;
    }
    for (int32_t x = 0, j = 0; x < W; x++) {
      while (z[j + 1] < x) j++;
      double dx = x - v[j], dy = y - f[v[j]];
      d[x] = (float)(dx * dx + dy * dy);
      if (c) c[x] = (int32_t)((size_t)f[v[j]] * W + v[j]);
    }
  }
  free(fila_de); free(v); free(z);
}

/*
 * Partes conexas (por los lados) de píxeles del mismo valor: en `parte`, cuál
 * es cada píxel (0, 1, 2…). Devuelve cuántas hay.
 */
static int32_t raiz(int32_t *p, int32_t i) { while (p[i] != i) { p[i] = p[p[i]]; i = p[i]; } return i; }
int32_t partes(const int16_t *r, int32_t W, int32_t H, int32_t *parte) {
  int32_t n = 0, cabe = 1 << 16, *p = malloc((size_t)cabe * sizeof(int32_t));
  for (int32_t y = 0; y < H; y++) {
    const int16_t *f = r + (size_t)y * W; int32_t *q = parte + (size_t)y * W;
    for (int32_t x = 0; x < W; x++) {
      int32_t i = x && f[x] == f[x - 1] ? q[x - 1] : -1;
      if (y && f[x] == f[x - W]) {
        int32_t j = raiz(p, q[x - W]);
        if (i < 0) i = j;
        else if ((i = raiz(p, i)) != j) { if (i < j) p[j] = i; else { p[i] = j; i = j; } }
      }
      if (i < 0) { if (n == cabe) { cabe *= 2; p = realloc(p, (size_t)cabe * sizeof(int32_t)); } p[n] = n; i = n++; }
      q[x] = i;
    }
  }
  int32_t m = 0;
  for (int32_t i = 0; i < n; i++) p[i] = p[i] == i ? -(++m) : p[i];        /* las raíces, numeradas (en negativo) */
  for (int32_t i = 0; i < n; i++) if (p[i] >= 0) p[i] = p[p[i]];            /* cada raíz va antes que las suyas */
  for (size_t k = 0; k < (size_t)W * H; k++) parte[k] = -p[parte[k]] - 1;
  free(p);
  return m;
}

/* ── Contornos ─────────────────────────────────────────────────────────── */

#define VALOR(x, y) ((x) < 0 || (y) < 0 || (x) >= W || (y) >= H ? -2 : r[(size_t)(y) * W + (x)])
/* Hay línea entre dos valores si son distintos; entre tierra sin estado y mar, no. */
static inline int linea(int a, int b) { return a != b && (a >= 0 || b >= 0); }

/*
 * Las líneas entre valores distintos, como cadenas de esquinas de píxel de un
 * cruce a otro (o cerradas, si no pasan por ninguno). En una esquina hay un
 * cruce si no se juntan justo dos bordes, o si no separan los mismos dos
 * valores. Devuelve cuántas cadenas hay (-1 si no caben). Por cadena:
 * fin[i], izq[i], der[i] (el valor a cada lado, según se recorre) y si es
 * cerrada; por esquina, xy; y por borde (el que sale de esa esquina), agua: 1
 * si a los dos lados hay mar; 2, si va entre dos formas exactas (o entre una y
 * lo demás; exacta: la de cada píxel); 4, si va por un río (rio: 1 y 2, sus
 * dos orillas). exacta y rio pueden faltar.
 */
int32_t contornos(const int16_t *r, const uint8_t *mar, const int16_t *exacta, const uint8_t *rio, int32_t W, int32_t H, int32_t *xy, uint8_t *agua, int64_t caben_puntos,
                  int64_t *fin, int16_t *izq, int16_t *der, uint8_t *cerrada, int32_t caben_cadenas) {
  static const int DX[4] = {0, 1, 0, -1}, DY[4] = {-1, 0, 1, 0}; /* norte, este, sur, oeste */
  size_t A = (size_t)W + 1, B = (size_t)H + 1;
  uint8_t *hecho = calloc(A * B, 1); /* bit 0: el borde que sale al este; bit 1: el que sale al sur */
  int64_t np = 0; int32_t nc = 0;
  /* Los dos píxeles a los lados del borde que sale de (x, y) hacia d: a la izquierda y a la derecha. */
  #define LADOS(x, y, d, i, j, k, l) do { \
    switch (d) { case 0: i = x - 1; j = y - 1; k = x; l = y - 1; break; case 1: i = x; j = y - 1; k = x; l = y; break; \
                 case 2: i = x; j = y; k = x - 1; l = y; break; default: i = x - 1; j = y; k = x - 1; l = y - 1; } } while (0)
  #define MARCA(x, y, d) (hecho[((y) - ((d) == 0)) * A + (x) - ((d) == 3)] & ((d) & 1 ? 1 : 2))
  #define MARCAR(x, y, d) (hecho[((y) - ((d) == 0)) * A + (x) - ((d) == 3)] |= ((d) & 1 ? 1 : 2))
  for (int vuelta = 0; vuelta < 2; vuelta++) { /* primero, las que salen de un cruce; luego, las cerradas */
    for (int32_t y = 0; y <= H; y++) {
      for (int32_t x = 0; x <= W; x++) {
        int no = VALOR(x - 1, y - 1), ne = VALOR(x, y - 1), so = VALOR(x - 1, y), se = VALOR(x, y);
        if (no == ne && so == se && no == so) continue;
        int hay[4] = {linea(no, ne), linea(ne, se), linea(so, se), linea(no, so)};
        int n = hay[0] + hay[1] + hay[2] + hay[3];
        if (!n) continue;
        int cruce = n != 2;
        if (!cruce) { /* ¿los dos bordes separan lo mismo? */
          int p[2][2], q = 0;
          for (int d = 0; d < 4; d++) if (hay[d]) { int i, j, k, l; LADOS(x, y, d, i, j, k, l); int a = VALOR(i, j), b = VALOR(k, l); p[q][0] = a < b ? a : b; p[q][1] = a < b ? b : a; q++; }
          cruce = p[0][0] != p[1][0] || p[0][1] != p[1][1];
        }
        if (cruce == (vuelta == 1)) continue;
        for (int d0 = 0; d0 < 4; d0++) {
          if (!hay[d0] || MARCA(x, y, d0)) continue;
          if (nc >= caben_cadenas) { free(hecho); return -1; }
          int d = d0; int32_t cx = x, cy = y; int i, j, k, l;
          LADOS(cx, cy, d, i, j, k, l);
          int L = VALOR(i, j), R = VALOR(k, l);
          izq[nc] = (int16_t)L; der[nc] = (int16_t)R; cerrada[nc] = vuelta == 1;
          for (;;) {
            if (np + 2 >= caben_puntos) { free(hecho); return -1; }
            LADOS(cx, cy, d, i, j, k, l);
            int ma = i < 0 || j < 0 || i >= W || j >= H || mar[(size_t)j * W + i], mb = k < 0 || l < 0 || k >= W || l >= H || mar[(size_t)l * W + k];
            int ea = -1, eb = -1, orillas = 0;
            if (!(i < 0 || j < 0 || i >= W || j >= H)) { size_t a = (size_t)j * W + i; if (exacta) ea = exacta[a]; if (rio) orillas += rio[a]; }
            if (!(k < 0 || l < 0 || k >= W || l >= H)) { size_t b = (size_t)l * W + k; if (exacta) eb = exacta[b]; if (rio) orillas += rio[b]; }
            xy[2 * np] = cx; xy[2 * np + 1] = cy; agua[np++] = ma && mb ? 1 : ea != eb ? 2 : orillas == 3 ? 4 : 0;
            MARCAR(cx, cy, d);
            cx += DX[d]; cy += DY[d];
            if (vuelta && cx == x && cy == y) break;
            /* ¿Sigue? Solo si aquí se juntan dos bordes que separan lo mismo. */
            int sale = -1, otros = 0;
            for (int e = 0; e < 4; e++) {
              if (e == ((d + 2) & 3)) continue;
              LADOS(cx, cy, e, i, j, k, l);
              int a = VALOR(i, j), b = VALOR(k, l);
              if (linea(a, b)) { otros++; if (a == L && b == R) sale = e; }
            }
            if (otros != 1 || sale < 0) break;
            d = sale;
          }
          xy[2 * np] = cx; xy[2 * np + 1] = cy; agua[np++] = 0;
          fin[nc++] = np;
        }
      }
    }
  }
  free(hecho);
  return nc;
}

/*
 * Pone cada cadena en una forma única, para reconocer la misma en otro año:
 * las abiertas empiezan por el menor de sus extremos (fila y luego columna) y
 * las cerradas, por la menor de sus esquinas, hacia la menor de sus vecinas.
 * Si se les da la vuelta, cambian también sus lados. huella: un número que
 * depende de todas sus esquinas y de por dónde van por el agua.
 */
static inline int menor(const int32_t *a, const int32_t *b) { return a[1] != b[1] ? a[1] < b[1] : a[0] < b[0]; }
void ordenar(int32_t *xy, uint8_t *agua, const int64_t *fin, int32_t n, int16_t *izq, int16_t *der, uint8_t *cerrada, uint64_t *huella) {
  int64_t a = 0, cabe = 0; int32_t *t = NULL; uint8_t *ta = NULL;
  for (int32_t c = 0; c < n; a = fin[c++]) {
    int32_t *p = xy + 2 * a; uint8_t *w = agua + a; int64_t m = fin[c] - a, u = m - 1; /* u bordes */
    int junta = p[0] == p[2 * u] && p[1] == p[2 * u + 1];
    cerrada[c] = junta && cerrada[c];
    int64_t i0 = 0; int vuelta;
    if (cerrada[c]) {
      for (int64_t i = 1; i < u; i++) if (menor(p + 2 * i, p + 2 * i0)) i0 = i;
      vuelta = menor(p + 2 * ((i0 + u - 1) % u), p + 2 * ((i0 + 1) % u));
    } else vuelta = junta ? menor(p + 2 * (u - 1), p + 2) : menor(p + 2 * u, p);
    if (i0 || vuelta) {
      if (m > cabe) { cabe = 2 * m; t = realloc(t, (size_t)cabe * 2 * sizeof(int32_t)); ta = realloc(ta, (size_t)cabe); }
      for (int64_t i = 0; i < m; i++) {
        int64_t j = cerrada[c] ? (vuelta ? ((i0 - i) % u + u) % u : (i0 + i) % u) : u - i;
        t[2 * i] = p[2 * j]; t[2 * i + 1] = p[2 * j + 1];
        /* el borde que sale de esa esquina: al revés, el que llegaba a ella */
        ta[i] = i == u ? 0 : vuelta ? w[cerrada[c] ? ((j - 1) % u + u) % u : j - 1] : w[j];
      }
      memcpy(p, t, (size_t)m * 2 * sizeof(int32_t)); memcpy(w, ta, (size_t)m);
      if (vuelta) { int16_t l = izq[c]; izq[c] = der[c]; der[c] = l; }
    }
    uint64_t h = 1469598103934665603ULL ^ (uint64_t)cerrada[c];
    for (int64_t i = 0; i < m; i++) { h = (h ^ (uint64_t)(uint32_t)p[2 * i]) * 1099511628211ULL; h = (h ^ (uint64_t)(uint32_t)p[2 * i + 1]) * 1099511628211ULL; h = (h ^ w[i]) * 1099511628211ULL; h ^= h >> 29; }
    huella[c] = h;
  }
  free(t); free(ta);
}

/* ── Quitar los escalones ──────────────────────────────────────────────── */

/*
 * Suaviza cadenas de puntos separados un píxel con una media ponderada (de
 * Gauss) de sus vecinos. sigma[y]: su anchura en la fila y, en píxeles (así
 * mide siempre los mismos km); factor[c]: por cuánto se multiplica en la
 * cadena c (menos de 1 en los contornos pequeños, que si no encogerían; 0 en
 * las que se quedan como están). Los
 * extremos de una abierta no se mueven (lo que falta más allá se toma
 * reflejado respecto a ellos), y ningún punto se aleja más de tope[y] píxeles.
 */
#define RADIO 200
void suavizar(const double *xy, const int64_t *fin, int32_t n, const uint8_t *cerrada, const double *sigma, const double *factor, const double *tope, int32_t filas, double *sal) {
  int32_t de_fila = -1; double w[RADIO + 1]; int R = 0;
  int64_t a = 0;
  for (int32_t c = 0; c < n; a = fin[c++]) {
    int64_t m = fin[c] - a, u = cerrada[c] ? m - 1 : m; /* la cerrada repite el primer punto al final */
    const double *p = xy + 2 * a; double *q = sal + 2 * a;
    double usado = -1;
    if (factor[c] <= 0) { memcpy(q, p, (size_t)m * 2 * sizeof(double)); continue; }
    for (int64_t i = 0; i < u; i++) {
      int32_t y = p[2 * i + 1] < 0 ? 0 : p[2 * i + 1] < filas ? (int32_t)p[2 * i + 1] : filas - 1;
      double s = sigma[y] * factor[c];
      if (y != de_fila || s != usado) {
        R = (int)ceil(3.2 * s); if (R > RADIO) R = RADIO;
        for (int k = 0; k <= R; k++) w[k] = exp(-0.5 * k * k / (s * s));
        de_fila = y; usado = s;
      }
      if ((!cerrada[c] && (i == 0 || i == u - 1)) || u < 3 || s < 0.2) { q[2 * i] = p[2 * i]; q[2 * i + 1] = p[2 * i + 1]; continue; }
      double sx = 0, sy = 0, sw = w[0]; /* sumas de diferencias con el propio punto: iguales en cualquier sentido */
      for (int k = 1; k <= R; k++) {
        double x1, y1, x2, y2;
        if (cerrada[c]) {
          int64_t g = ((i - k) % u + u) % u, h = (i + k) % u;
          x1 = p[2 * g]; y1 = p[2 * g + 1]; x2 = p[2 * h]; y2 = p[2 * h + 1];
        } else {
          int64_t g = i - k, h = i + k, z = u - 1;
          if (g >= 0) { x1 = p[2 * g]; y1 = p[2 * g + 1]; }
          else { int64_t e = -g > z ? z : -g; x1 = 2.0 * p[0] - p[2 * e]; y1 = 2.0 * p[1] - p[2 * e + 1]; }
          if (h <= z) { x2 = p[2 * h]; y2 = p[2 * h + 1]; }
          else { int64_t e = 2 * z - h < 0 ? 0 : 2 * z - h; x2 = 2.0 * p[2 * z] - p[2 * e]; y2 = 2.0 * p[2 * z + 1] - p[2 * e + 1]; }
        }
        sx += w[k] * (x1 + x2 - 2.0 * p[2 * i]); sy += w[k] * (y1 + y2 - 2.0 * p[2 * i + 1]); sw += 2 * w[k];
      }
      double dx = sx / sw, dy = sy / sw, d = sqrt(dx * dx + dy * dy);
      if (d > tope[y]) { dx *= tope[y] / d; dy *= tope[y] / d; }
      q[2 * i] = p[2 * i] + dx; q[2 * i + 1] = p[2 * i + 1] + dy;
    }
    if (cerrada[c]) { q[2 * u] = q[0]; q[2 * u + 1] = q[1]; }
  }
}

/*
 * Qué bordes de cada cadena no se dibujan porque van por el agua: las tiradas
 * de más de `minimo` bordes con mar a los dos lados, menos los `margen`
 * primeros y últimos (para que la línea llegue a la orilla).
 */
void tapar(const uint8_t *agua, const int64_t *fin, int32_t n, int32_t minimo, int32_t margen, uint8_t *oculto) {
  int64_t a = 0;
  for (int32_t c = 0; c < n; a = fin[c++]) {
    int64_t u = fin[c] - 1;
    for (int64_t i = a; i < fin[c]; i++) oculto[i] = 0;
    for (int64_t i = a; i < u;) {
      if (!(agua[i] & 1)) { i++; continue; }
      int64_t j = i;
      while (j < u && agua[j] & 1) j++;
      if (j - i > minimo) for (int64_t k = i == a ? i : i + margen; k < (j == u ? j : j - margen); k++) oculto[k] = 1;
      i = j;
    }
  }
}

# Simulador ecocardiográfico (corazón sano)

Simulador web de ecocardiografía transtorácica de un corazón adulto sano. La imagen en modo B, M y Doppler se calcula en el navegador a partir de un modelo 3D del corazón que late; no son videos.

Abrir `index.html` en un navegador. No necesita servidor ni instalación.

## Archivos

- `model4d.js`: corazón 3D (cámaras, válvulas, grandes vasos) y cortes por vista.
- `engine.js`: formación de la imagen (speckle, haz, atenuación).
- `phys.js`: ciclo cardíaco y respiración.
- `views.js`: vistas dibujadas en 2D.
- `seg.js`: segmentación automática y comparación con el modelo.
- `app.js`: interfaz.
- `hcdata.js`, `real/`: tiempos y registros de HeartCycle.
- `camus/`: muestra del paciente 1 de CAMUS.

## Datos y licencias

- HeartCycle (PhysioNet, doi:10.13026/z865-eb23), licencia ODC-By.
- CAMUS (Leclerc et al., IEEE TMI 2019), licencia CC BY-NC-SA 4.0: uso no comercial, con atribución y misma licencia.

Uso docente. No es un dispositivo médico.

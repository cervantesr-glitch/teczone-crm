-- Puesto del usuario, se imprime debajo del nombre en la firma de cotizaciones (FR-17, FR-06).
-- Columna opcional: los usuarios existentes quedan sin puesto y conservan "Ejecutivo de ventas".
-- AlterTable
ALTER TABLE `users` ADD COLUMN `job_title` VARCHAR(100) NULL;

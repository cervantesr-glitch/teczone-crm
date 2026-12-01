-- Firma del vendedor, estatus Facturado con número de factura, cobranza/comisiones e IVA por empresa.

-- IVA para ventas por empresa emisora (8% o 16%); las existentes quedan en 16%.
ALTER TABLE `companies` ADD COLUMN `sales_tax_rate` DECIMAL(5, 2) NOT NULL DEFAULT 16;

-- Nuevo estatus Facturado.
ALTER TABLE `quote_status_history` MODIFY `from_status` ENUM('BORRADOR', 'PENDIENTE_APROBACION', 'AUTORIZADA', 'ENVIADA', 'EN_NEGOCIACION', 'ACEPTADA', 'RECHAZADA', 'VENCIDA', 'FACTURADO') NULL,
    MODIFY `to_status` ENUM('BORRADOR', 'PENDIENTE_APROBACION', 'AUTORIZADA', 'ENVIADA', 'EN_NEGOCIACION', 'ACEPTADA', 'RECHAZADA', 'VENCIDA', 'FACTURADO') NOT NULL;

-- Número de factura y pago de la cotización.
ALTER TABLE `quotes` ADD COLUMN `invoice_number` VARCHAR(40) NULL,
    ADD COLUMN `invoiced_at` DATETIME(3) NULL,
    ADD COLUMN `paid_at` DATE NULL,
    ADD COLUMN `payment_registered_by_id` CHAR(36) NULL,
    MODIFY `status` ENUM('BORRADOR', 'PENDIENTE_APROBACION', 'AUTORIZADA', 'ENVIADA', 'EN_NEGOCIACION', 'ACEPTADA', 'RECHAZADA', 'VENCIDA', 'FACTURADO') NOT NULL DEFAULT 'BORRADOR';

-- Firma y % de comisión propio del vendedor.
ALTER TABLE `users` ADD COLUMN `commission_pct` DECIMAL(5, 2) NULL,
    ADD COLUMN `signature` MEDIUMBLOB NULL,
    ADD COLUMN `signature_mime` VARCHAR(40) NULL;

CREATE INDEX `quotes_company_id_invoice_number_idx` ON `quotes`(`company_id`, `invoice_number`);
CREATE INDEX `quotes_status_paid_at_idx` ON `quotes`(`status`, `paid_at`);
CREATE INDEX `quotes_payment_registered_by_id_idx` ON `quotes`(`payment_registered_by_id`);

ALTER TABLE `quotes` ADD CONSTRAINT `quotes_payment_registered_by_id_fkey` FOREIGN KEY (`payment_registered_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

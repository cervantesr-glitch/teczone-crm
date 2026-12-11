-- Imagen opcional en partidas libres (se imprime debajo de la descripción).
CREATE TABLE `quote_images` (
    `id` CHAR(36) NOT NULL,
    `quote_id` CHAR(36) NOT NULL,
    `data` MEDIUMBLOB NOT NULL,
    `mime` VARCHAR(40) NOT NULL,
    `created_by_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `quote_images_quote_id_idx`(`quote_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `quote_items` ADD COLUMN `image_id` CHAR(36) NULL;

CREATE INDEX `quote_items_image_id_idx` ON `quote_items`(`image_id`);

ALTER TABLE `quote_images` ADD CONSTRAINT `quote_images_quote_id_fkey` FOREIGN KEY (`quote_id`) REFERENCES `quotes`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `quote_items` ADD CONSTRAINT `quote_items_image_id_fkey` FOREIGN KEY (`image_id`) REFERENCES `quote_images`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

# Arquitectura Técnica — MVP v1.0 (Basel-Stadt)

## 1. Fronteras de Módulos (`src/`)
- `src/domain/rules/`: Funciones puras en TypeScript sin dependencias externas ni llamadas a red/IA. Implementan el motor jurídico determinista (`EARS-LEG-001` a `005`).
- `src/domain/ledger/`: Lógica del libro mayor bitemporal inmutable (`EARS-FLT-001` a `003`).
- `src/services/extraction/`: Adaptador de IA + esquemas `Zod` estrictos (`EARS-DOC-002`). Devuelve `proposed_fields` con `confidence` (0-1) y `bounding_box`.
- `src/app/[locale]/`: Rutas Next.js 15 App Router con `next-intl` (`de`, `en`, `es`).

## 2. Esquema PostgreSQL Bitemporal y RLS (Supabase `eu-central-1`)
- `documents`: `id`, `user_id`, `storage_path`, `doc_type`, `employer_name`, `target_company`, `contract_type` (`rahmenvertrag` | `einsatzvertrag` | `unbefristet`), `canton`, `period_start`, `period_end` (nulo solo si `open_ended`), `open_ended`, `employer_address`, `verification_status` (`pending` | `verified` | `rejected`), `created_at`.
- `ledger_entries` (Append-Only): `id`, `user_id`, `document_id`, `parent_entry_id` (para `Storno`/`Nachzahlung`), `entry_type` (`normalstunden` | `krankentaggeld` | `unfall_taggeld` | `ferien` | `lohn_basis` | `dreizehnter` | `feiertag` | `ferien_rueckbehalt` | `zulage`), `accrual_start` (fecha real), `accrual_end`, `settlement_date` (fecha nómina), `quantity`, `unit`, `amount_chf`, `status` (`proposed` | `confirmed`), `created_at`.
- `permit_profiles`: `id`, `user_id`, `permit_type` (`L` | `B` | `C`), `nationality_group` (`EU_EFTA` | `THIRD_COUNTRY`), `valid_until`, `canton`, `work_authorized`, `back_side_verified`, y datos opcionales del solicitante (`applicant_name`, `address_line`, `postal_code`, `city`).
- **Política RLS obligatoria en todas las tablas:** `USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)`. Prohibido `UPDATE` o `DELETE` sobre registros confirmados en `ledger_entries`.

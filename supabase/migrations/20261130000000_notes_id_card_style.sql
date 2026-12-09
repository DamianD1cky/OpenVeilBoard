-- Allow the 证件卡 (id_card) note style that the clients already render and
-- offer in the inspector. The original constraint on notes.card_style
-- (20261123000000) predates the id_card style, so any insert or update of an
-- id_card note failed with "violates check constraint notes_card_style_check".
alter table public.notes
  drop constraint if exists notes_card_style_check;

alter table public.notes
  add constraint notes_card_style_check
  check (card_style in ('polaroid', 'note', 'dossier', 'urgent', 'id_card'));

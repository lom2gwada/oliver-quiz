-- Révision : une sixième boîte de Leitner (jour même, 1, 3, 7, 14, 30 jours — voir BOX_INTERVAL_DAYS côté
-- client), mêmes intervalles que Quiz Caraïbes et Periodic Quiz. Seule la borne haute change : les lignes
-- existantes gardent leur boîte et leur échéance, les nouveaux intervalles valent à partir de la
-- prochaine réponse. À appliquer AVANT de déployer le code, sinon l'écriture d'une boîte 6 est refusée.
alter table public.question_progress
  drop constraint question_progress_box_check,
  add constraint question_progress_box_check check (box between 1 and 6);

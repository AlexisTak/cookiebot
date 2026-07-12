import { connectDB } from "@/lib/db";
import Guild, { GuildDoc } from "@/lib/models/Guild";
import SettingsCard from "@/components/SettingsCard";
import SectionForm from "@/components/SectionForm";
import { SelectField, TextAreaField, TextField, ToggleField } from "@/components/Field";
import { updateAutomodSettings } from "./actions";
import { requireGuildPage } from "@/lib/authorize";

const STYLES = {
  heading: "mb-6 text-2xl font-semibold text-[var(--text)]",
};

const ACTION_OPTIONS = [
  { value: "delete", label: "Delete message" },
  { value: "warn", label: "Delete + warn" },
  { value: "timeout", label: "Delete + timeout" },
];

const TIMEOUT_OPTIONS = [
  { value: "60", label: "60 seconds" },
  { value: "300", label: "5 minutes" },
  { value: "600", label: "10 minutes" },
  { value: "3600", label: "1 hour" },
  { value: "86400", label: "1 day" },
  { value: "604800", label: "1 week" },
];

type AutomodFields = Pick<
  GuildDoc,
  | "automodEnabled"
  | "automodBannedWords"
  | "automodSpam"
  | "automodMentions"
  | "automodInvites"
  | "automodAction"
  | "automodTimeoutSeconds"
  | "automodBannedWordList"
  | "automodMentionLimit"
>;

export default async function AutomodSettingsPage({
  params,
}: {
  params: Promise<{ guildId: string }>;
}) {
  const { guildId } = await params;
  await requireGuildPage(guildId);
  await connectDB();

  const guildDoc = await Guild.findOne({ guildId }).lean<GuildDoc>();

  // guildDoc may predate the automod fields being added to the schema —
  // Mongoose defaults only apply to documents created after the schema changed,
  // so merge field-by-field instead of an all-or-nothing fallback.
  const guild: AutomodFields = {
    automodEnabled: guildDoc?.automodEnabled ?? false,
    automodBannedWords: guildDoc?.automodBannedWords ?? false,
    automodSpam: guildDoc?.automodSpam ?? false,
    automodMentions: guildDoc?.automodMentions ?? false,
    automodInvites: guildDoc?.automodInvites ?? false,
    automodAction: guildDoc?.automodAction ?? "delete",
    automodTimeoutSeconds: guildDoc?.automodTimeoutSeconds ?? 300,
    automodBannedWordList: guildDoc?.automodBannedWordList ?? [],
    automodMentionLimit: guildDoc?.automodMentionLimit ?? 5,
  };

  return (
    <>
      <h1 className={STYLES.heading}>Auto-modération</h1>
      <SectionForm action={updateAutomodSettings.bind(null, guildId)}>
        <SettingsCard
          title="Auto-modération"
          description="Agit automatiquement sur les messages qui enfreignent tes règles."
        >
          <ToggleField
            label="Activer l'auto-modération"
            name="automodEnabled"
            defaultChecked={guild.automodEnabled}
          />
        </SettingsCard>

        <SettingsCard title="Filtres" description="Choisis les contrôles appliqués à chaque message.">
          <ToggleField
            label="Mots interdits"
            description="Bloque les messages contenant un mot de la liste ci-dessous."
            name="automodBannedWords"
            defaultChecked={guild.automodBannedWords}
          />
          <ToggleField
            label="Spam / flood"
            description="Repère les membres qui envoient des messages trop vite."
            name="automodSpam"
            defaultChecked={guild.automodSpam}
          />
          <ToggleField
            label="Mentions excessives"
            description="Repère les messages mentionnant trop de membres ou de rôles à la fois."
            name="automodMentions"
            defaultChecked={guild.automodMentions}
          />
          <TextField
            label="Limite de mentions"
            description="Nombre maximal de mentions autorisées dans un seul message."
            name="automodMentionLimit"
            defaultValue={String(guild.automodMentionLimit)}
          />
          <ToggleField
            label="Liens d'invitation"
            description="Bloque les liens d'invitation Discord envoyés par les non-membres du staff."
            name="automodInvites"
            defaultChecked={guild.automodInvites}
          />
        </SettingsCard>

        <SettingsCard title="Mots interdits" description="Séparés par une virgule ou un retour à la ligne.">
          <TextAreaField
            label="Liste de mots"
            name="automodBannedWordList"
            defaultValue={guild.automodBannedWordList.join("\n")}
          />
        </SettingsCard>

        <SettingsCard title="Action" description="Ce qui se passe quand un filtre se déclenche.">
          <SelectField
            label="Action"
            name="automodAction"
            defaultValue={guild.automodAction}
            options={ACTION_OPTIONS}
          />
          <SelectField
            label="Durée d'exclusion"
            description="Utilisé quand l'action ci-dessus est réglée sur Supprimer + exclure."
            name="automodTimeoutSeconds"
            defaultValue={String(guild.automodTimeoutSeconds)}
            options={TIMEOUT_OPTIONS}
          />
        </SettingsCard>
      </SectionForm>
    </>
  );
}

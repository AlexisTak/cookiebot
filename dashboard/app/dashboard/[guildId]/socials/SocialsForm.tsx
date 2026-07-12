"use client";

import { useState } from "react";
import { addAccountAction, removeAccountAction, setChannelAction } from "./actions";

type Account = {
  _id: string;
  platform: string;
  username: string;
  lastPostId: string;
};

export function SocialsForm({
  guildId,
  userId,
  accounts,
  currentChannelId,
  channels,
}: {
  guildId: string;
  userId: string;
  accounts: Account[];
  currentChannelId: string;
  channels: { id: string; name: string }[];
}) {
  const [platform, setPlatform] = useState("tiktok");
  const [username, setUsername] = useState("");
  const [channelId, setChannelId] = useState(currentChannelId);

  return (
    <div className="space-y-8">
      <section>
        <h2 className="text-lg font-semibold mb-2">Salon de notification</h2>
        <form action={setChannelAction} className="flex gap-2">
          <input type="hidden" name="guildId" value={guildId} />
          <select
            name="channelId"
            value={channelId}
            onChange={(e) => setChannelId(e.target.value)}
            className="border rounded px-2 py-1 bg-bg-dark text-white"
          >
            <option value="">— Choisir un salon —</option>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                #{c.name}
              </option>
            ))}
          </select>
          <button type="submit" className="px-3 py-1 rounded bg-primary text-white">
            Enregistrer
          </button>
        </form>
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-2">Ajouter un compte</h2>
        <form action={addAccountAction} className="flex gap-2">
          <input type="hidden" name="guildId" value={guildId} />
          <input type="hidden" name="userId" value={userId} />
          <select
            name="platform"
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
            className="border rounded px-2 py-1 bg-bg-dark text-white"
          >
            <option value="tiktok">TikTok</option>
            <option value="instagram">Instagram</option>
          </select>
          <input
            name="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="@username"
            className="border rounded px-2 py-1 bg-bg-dark text-white"
          />
          <button type="submit" className="px-3 py-1 rounded bg-primary text-white">
            Ajouter
          </button>
        </form>
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-2">Comptes surveillés</h2>
        {accounts.length === 0 ? (
          <p className="text-gray-400">Aucun compte.</p>
        ) : (
          <ul className="space-y-2">
            {accounts.map((a) => (
              <li
                key={a._id}
                className="flex items-center justify-between bg-bg-dark p-2 rounded"
              >
                <span>
                  <strong>{a.platform}</strong> @{a.username}
                  {a.lastPostId && (
                    <span className="text-gray-500 text-sm ml-2">
                      dernier: {a.lastPostId}
                    </span>
                  )}
                </span>
                <form action={removeAccountAction}>
                  <input type="hidden" name="guildId" value={guildId} />
                  <input type="hidden" name="platform" value={a.platform} />
                  <input type="hidden" name="username" value={a.username} />
                  <button
                    type="submit"
                    className="text-red-400 hover:text-red-300 text-sm"
                  >
                    Supprimer
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

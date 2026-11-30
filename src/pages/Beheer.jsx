import { useEffect, useState } from "react";
import { collection, onSnapshot, orderBy, query, deleteDoc, doc, writeBatch, serverTimestamp } from "firebase/firestore";
import { signOut } from "firebase/auth";
import { db, auth } from "../firebase/config";
import { useAuth } from "../context/AuthContext";
import { useNavigate } from "react-router-dom";
import WerkmomentForm from "../components/WerkmomentForm";
import { exporteerWerkmomenten } from "../utils/excelExport";

const STATUS_LABELS = {
  not_invoiced: "Nog niet gefactureerd",
  pending_invoice: "Factuur aangevraagd / in opmaak",
  invoiced: "Gefactureerd",
};
const STATUS_COLORS = {
  not_invoiced: "bg-orange-100 text-orange-800",
  pending_invoice: "bg-blue-100 text-blue-800",
  invoiced: "bg-green-100 text-green-800",
};

function formatDuur(min) {
  if (!min || min <= 0) return "—";
  return `${Math.floor(min / 60)}u ${String(min % 60).padStart(2, "0")}m`;
}

export default function Beheer() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editLog, setEditLog] = useState(null);
  const [exportBezig, setExportBezig] = useState(false);
  const [exportFout, setExportFout] = useState("");
  const [factureerBezig, setFactureerBezig] = useState(false);
  const [factureerMelding, setFactureerMelding] = useState(null);

  useEffect(() => {
    if (user === null) navigate("/login");
  }, [user, navigate]);

  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, "workLogs"), orderBy("date", "desc"));
    const unsub = onSnapshot(q, (snap) => {
      setLogs(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      setLoading(false);
    });
    return unsub;
  }, [user]);

  async function handleVerwijder(id) {
    if (!window.confirm("Ben je zeker dat je dit werkmoment wilt verwijderen?")) return;
    await deleteDoc(doc(db, "workLogs", id));
  }

  function handleBewerk(log) {
    setEditLog(log);
    setShowForm(true);
  }

  function handleNieuw() {
    setEditLog(null);
    setShowForm(true);
  }

  function handleFormSluit() {
    setShowForm(false);
    setEditLog(null);
  }

  async function handleExport() {
    setExportFout("");
    if (logs.length === 0) {
      setExportFout("Er zijn nog geen werkmomenten om te exporteren.");
      return;
    }
    setExportBezig(true);
    try {
      await exporteerWerkmomenten(logs);
    } catch (fout) {
      // Toon de echte oorzaak: een generieke melding maakt het onmogelijk
      // om te zien wat er scheelt.
      console.error("Excel-export mislukt:", fout);
      setExportFout(`Het Excel-bestand kon niet aangemaakt worden: ${fout?.message || fout}`);
    } finally {
      setExportBezig(false);
    }
  }

  async function handleAllesGefactureerd() {
    setFactureerMelding(null);
    const teWijzigen = logs.filter((l) => l.status !== "invoiced");
    if (teWijzigen.length === 0) return;
    if (!window.confirm(
      `${teWijzigen.length} werkmoment(en) op "Gefactureerd" zetten?\n\n` +
      "Dit geldt voor alle werkmomenten die nog niet gefactureerd zijn."
    )) return;

    setFactureerBezig(true);
    try {
      // Firestore staat max. 500 schrijfacties per batch toe.
      for (let i = 0; i < teWijzigen.length; i += 500) {
        const batch = writeBatch(db);
        for (const log of teWijzigen.slice(i, i + 500)) {
          batch.update(doc(db, "workLogs", log.id), {
            status: "invoiced",
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      setFactureerMelding({ ok: true, tekst: `${teWijzigen.length} werkmoment(en) op "Gefactureerd" gezet.` });
    } catch (fout) {
      console.error("Bulk-factureren mislukt:", fout);
      setFactureerMelding({ ok: false, tekst: `Bijwerken mislukt: ${fout?.message || fout}` });
    } finally {
      setFactureerBezig(false);
    }
  }

  async function handleUitloggen() {
    await signOut(auth);
    navigate("/");
  }

  if (user === undefined) return <p className="text-gray-500 mt-8 text-center">Laden...</p>;
  if (user === null) return null;

  return (
    <div>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">Beheer</h1>
          <p className="text-sm text-gray-500">Ingelogd als {user.email}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={handleNieuw}
            className="bg-blue-600 text-white px-4 py-2 rounded-lg font-medium hover:bg-blue-700 text-sm">
            + Nieuw werkmoment
          </button>
          <button onClick={handleExport} disabled={exportBezig || loading || logs.length === 0}
            title="Exporteer alle werkmomenten naar een Excel-bestand"
            className="bg-green-600 text-white px-4 py-2 rounded-lg font-medium hover:bg-green-700 disabled:opacity-50 disabled:hover:bg-green-600 text-sm">
            {exportBezig ? "Exporteren..." : `Excel-export (${logs.length})`}
          </button>
          <button onClick={handleAllesGefactureerd}
            disabled={factureerBezig || loading || logs.every((l) => l.status === "invoiced")}
            title="Zet alle werkmomenten die nog niet gefactureerd zijn in één keer op Gefactureerd"
            className="bg-emerald-700 text-white px-4 py-2 rounded-lg font-medium hover:bg-emerald-800 disabled:opacity-50 disabled:hover:bg-emerald-700 text-sm">
            {factureerBezig
              ? "Bijwerken..."
              : `Alles op gefactureerd (${logs.filter((l) => l.status !== "invoiced").length})`}
          </button>
          <button onClick={handleUitloggen}
            className="bg-gray-100 text-gray-700 px-4 py-2 rounded-lg font-medium hover:bg-gray-200 text-sm">
            Uitloggen
          </button>
        </div>
      </div>

      {exportFout && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-4 py-3 mb-4">
          {exportFout}
        </div>
      )}

      {factureerMelding && (
        <div className={`border text-sm rounded-lg px-4 py-3 mb-4 ${factureerMelding.ok
          ? "bg-green-50 border-green-200 text-green-700"
          : "bg-red-50 border-red-200 text-red-700"}`}>
          {factureerMelding.tekst}
        </div>
      )}

      {/* Formulier (modal) */}
      {showForm && (
        <WerkmomentForm log={editLog} onClose={handleFormSluit} userId={user.uid} />
      )}

      {/* Tabel */}
      {loading ? (
        <p className="text-gray-500 text-center py-8">Laden...</p>
      ) : logs.length === 0 ? (
        <div className="text-center py-16 text-gray-400">
          <p className="text-lg mb-2">Nog geen werkmomenten.</p>
          <p className="text-sm">Klik op "+ Nieuw werkmoment" om te beginnen.</p>
        </div>
      ) : (
        <div className="bg-white rounded-lg border border-gray-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b text-gray-600 text-xs uppercase tracking-wide">
              <tr>
                <th className="text-left px-4 py-3">Datum</th>
                <th className="text-left px-4 py-3">Uren</th>
                <th className="text-left px-4 py-3">Project / App</th>
                <th className="text-left px-4 py-3">Titel</th>
                <th className="text-left px-4 py-3">Status</th>
                <th className="text-left px-4 py-3">Acties</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {logs.map((log) => (
                <tr key={log.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 whitespace-nowrap font-medium">
                    {log.entryType === "period"
                      ? <><div>{log.dateFrom}</div><div className="text-xs text-gray-400">t/m {log.dateTo}</div></>
                      : log.date}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-gray-600">
                    {log.entryType === "period"
                      ? <span className="text-xs italic text-gray-400">periode</span>
                      : <div>{log.startTime} – {log.endTime}</div>}
                    <div className="text-blue-600 font-medium">{formatDuur(log.durationMinutes)}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium">{log.project}</div>
                    {log.appName && <div className="text-gray-400 text-xs">{log.appName}</div>}
                  </td>
                  <td className="px-4 py-3 max-w-xs">
                    <div>{log.title}</div>
                    {log.description && <div className="text-gray-400 text-xs mt-0.5 line-clamp-1">{log.description}</div>}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-1 rounded-full text-xs font-medium ${STATUS_COLORS[log.status] || STATUS_COLORS.not_invoiced}`}>
                      {STATUS_LABELS[log.status] || STATUS_LABELS.not_invoiced}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-3">
                      <button onClick={() => handleBewerk(log)}
                        className="text-blue-600 hover:underline text-xs font-medium">
                        Bewerken
                      </button>
                      <button onClick={() => handleVerwijder(log.id)}
                        className="text-red-500 hover:underline text-xs font-medium">
                        Verwijderen
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

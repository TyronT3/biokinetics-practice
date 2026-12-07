import { useState } from "react";
import { Link } from "react-router";
import { Loading } from "@/components/AdminLayout";
import { useTitle } from "@/lib/feedback";
import { useClientList } from "@/lib/queries";

export default function ClientsPage() {
  useTitle("Clients");
  const clients = useClientList();
  const [search, setSearch] = useState("");

  if (!clients.data) return <Loading />;
  const s = search.trim().toLowerCase();
  const rows = s
    ? clients.data.filter((c) =>
        [c.first_name, c.last_name, `${c.first_name} ${c.last_name}`, c.email, c.phone, c.medical_aid_name].some((f) =>
          f.toLowerCase().includes(s),
        ),
      )
    : clients.data;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>Clients</h1>
        <Link className="btn btn-primary" to="/admin/clients/new">
          + New client
        </Link>
      </div>
      <input
        className="input max-w-sm"
        placeholder="Search name, email, phone, medical aid…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <div className="card overflow-x-auto p-0">
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Phone</th>
              <th>Medical aid</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id}>
                <td>
                  <Link to={`/admin/clients/${c.id}`}>
                    {c.first_name} {c.last_name}
                  </Link>
                </td>
                <td>{c.email}</td>
                <td>{c.phone}</td>
                <td>{c.medical_aid_name}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={4} className="py-6 text-center text-slate-500">
                  {s ? "No clients match." : "No clients yet. They're added automatically when someone books online."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

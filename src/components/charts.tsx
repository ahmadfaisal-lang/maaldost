"use client";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const PALETTE = ["#1E4D3A", "#E8C77A", "#5B8F76", "#B98A2E", "#9DB8AA", "#7C8681", "#C9A55A", "#2F6B53"];

export function OrdersChart({ data }: { data: { day: string; orders: number; revenue: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <LineChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
        <CartesianGrid stroke="#E4DFD2" strokeDasharray="3 3" />
        <XAxis dataKey="day" tick={{ fontSize: 11, fill: "#7C8681" }} interval={4} />
        <YAxis yAxisId="o" allowDecimals={false} tick={{ fontSize: 11, fill: "#7C8681" }} width={32} />
        <YAxis yAxisId="r" orientation="right" tick={{ fontSize: 11, fill: "#7C8681" }} width={56} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
        <Tooltip formatter={(v, n) => (n === "revenue" ? `Rs ${Number(v).toLocaleString()}` : v)} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Line yAxisId="o" type="monotone" dataKey="orders" stroke="#1E4D3A" strokeWidth={2} dot={false} />
        <Line yAxisId="r" type="monotone" dataKey="revenue" stroke="#E8C77A" strokeWidth={2} dot={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function HBar({ data, dataKey = "value", nameKey = "name", height = 240 }: { data: Record<string, unknown>[]; dataKey?: string; nameKey?: string; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
        <CartesianGrid stroke="#E4DFD2" strokeDasharray="3 3" horizontal={false} />
        <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: "#7C8681" }} />
        <YAxis type="category" dataKey={nameKey} width={150} tick={{ fontSize: 11, fill: "#4A544F" }} />
        <Tooltip />
        <Bar dataKey={dataKey} fill="#1E4D3A" radius={[0, 4, 4, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function Donut({ data }: { data: { name: string; value: number }[] }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  if (!total) return <div className="flex h-[200px] items-center justify-center text-sm text-ink-400">No data yet</div>;
  return (
    <ResponsiveContainer width="100%" height={200}>
      <PieChart>
        <Pie data={data} dataKey="value" nameKey="name" innerRadius={50} outerRadius={80} paddingAngle={2}>
          {data.map((_, i) => (
            <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
          ))}
        </Pie>
        <Tooltip />
        <Legend wrapperStyle={{ fontSize: 12 }} />
      </PieChart>
    </ResponsiveContainer>
  );
}

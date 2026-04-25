function PlaceholderPage({ title }) {
  return (
    <div className="rounded-xl border border-[#BCD4E3] bg-white p-8 shadow-sm">
      <h2 className="text-2xl font-bold text-[#1A3C6E]">{title}</h2>
      <p className="mt-2 text-sm text-slate-600">
        This module can be extended with dedicated OLAP controls and visualizations.
      </p>
    </div>
  );
}

export default PlaceholderPage;

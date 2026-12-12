import api from "./api";

// Opens a report. The file needs the login token, so it can't be a plain link.
// PDFs open in a new tab, Word files are downloaded.
export default async function openReport(report) {
  const extension = report.file_path?.split(".").pop().toLowerCase();
  // The tab must be opened before waiting, or the browser blocks it as a popup
  const tab = extension === "pdf" ? window.open("", "_blank") : null;

  try {
    const res = await api.get(`/reports/${report.id}/file`, { responseType: "blob" });
    const url = URL.createObjectURL(res.data);
    if (tab) {
      tab.location.href = url;
    } else {
      const link = document.createElement("a");
      link.href = url;
      link.download = report.title?.toLowerCase().endsWith(`.${extension}`)
        ? report.title
        : `${report.title || "report"}.${extension}`;
      link.click();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (err) {
    tab?.close();
    throw err;
  }
}

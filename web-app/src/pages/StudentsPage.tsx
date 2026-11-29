import React, { useState } from "react";
import { Search, Plus, Download, Upload, Edit, Trash2 } from "lucide-react";
import { Student } from "../types";
import { studentService } from "../services/studentService";
import { Modal } from "../components/Modal";

interface StudentsPageProps {
  students: Student[];
  onRefresh: () => Promise<void> | void;
  onToast: (msg: string, type: "ok" | "warn" | "bad" | "info") => void;
}

export const StudentsPage: React.FC<StudentsPageProps> = ({
  students,
  onRefresh,
  onToast,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [residenceFilter, setResidenceFilter] = useState("all");
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [isAddOpen, setIsAddOpen] = useState(false);

  // New Student form state
  const [newRoll, setNewRoll] = useState("");
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newDept, setNewDept] = useState("Electronics Engineering");
  const [newCls, setNewCls] = useState("Section A");
  const [newSem, setNewSem] = useState(4);
  const [newGender, setNewGender] = useState<"Boy" | "Girl">("Boy");
  const [newRes, setNewRes] = useState<"Hosteller" | "Day Scholar">("Day Scholar");
  const [formErr, setFormErr] = useState("");
  const [editErr, setEditErr] = useState("");
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const filtered = students.filter((s) => {
    if (residenceFilter !== "all" && s.residence !== residenceFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      if (!s.rollNumber.toLowerCase().includes(q) && !s.name.toLowerCase().includes(q)) {
        return false;
      }
    }
    return true;
  });

  const handleCreateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr("");
    try {
      await studentService.addStudent({
        rollNumber: newRoll.trim().toUpperCase(),
        name: newName.trim(),
        email: newEmail.trim(),
        department: newDept.trim(),
        classSection: newCls.trim(),
        semester: newSem,
        academicYear: "2026-27",
        gender: newGender,
        residence: newRes,
        isActive: true,
      });
      setIsAddOpen(false);
      onRefresh();
      onToast(`Student ${newRoll} created and assigned hardware index.`, "ok");
    } catch (err: any) {
      setFormErr(err.message);
    }
  };

  const handleUpdateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent || isSavingEdit) return;
    setEditErr("");
    setIsSavingEdit(true);
    try {
      await studentService.updateStudent(selectedStudent.id, {
        name: selectedStudent.name.trim(),
        email: selectedStudent.email.trim(),
        department: selectedStudent.department.trim(),
        classSection: selectedStudent.classSection.trim(),
        gender: selectedStudent.gender,
        residence: selectedStudent.residence,
      });
      const updatedRoll = selectedStudent.rollNumber;
      await onRefresh();
      setSelectedStudent(null);
      onToast(`Student ${updatedRoll} updated successfully.`, "ok");
    } catch (err: any) {
      const msg = err?.message || "Failed to update student.";
      setEditErr(msg);
      onToast(msg, "bad");
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleDeleteStudent = async (id: string, roll: string) => {
    if (confirm(`Remove student ${roll} from the active roster?`)) {
      try {
        await studentService.deleteStudent(id);
        setSelectedStudent(null);
        await onRefresh();
        onToast(`Student ${roll} removed from roster.`, "info");
      } catch (err: any) {
        const msg = err?.message || "Failed to delete student.";
        setEditErr(msg);
        onToast(msg, "bad");
      }
    }
  };

  const handleExportCSV = () => {
    const csv = studentService.exportRosterCSV(students);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.setAttribute("download", "AttendEdge_Roster.csv");
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    onToast("Roster CSV downloaded.", "ok");
  };

  const handleImportCSV = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (evt) => {
      const text = String(evt.target?.result || "");
      const { valid, errors } = studentService.parseAndValidateRosterCSV(text);

      if (errors.length > 0) {
        alert("CSV Import Warnings:\n" + errors.slice(0, 5).join("\n"));
      }

      let imported = 0;
      for (const item of valid) {
        try {
          await studentService.addStudent(item);
          imported++;
        } catch {}
      }

      onRefresh();
      onToast(`Imported ${imported} students from CSV.`, "ok");
    };
    reader.readAsText(file);
  };

  return (
    <section className="card">
      <div className="toolbar">
        <div className="field search" style={{ minWidth: "220px", flex: "1 1 220px" }}>
          <label htmlFor="sq">Search</label>
          <div style={{ position: "relative" }}>
            <Search size={16} style={{ position: "absolute", left: "11px", top: "50%", transform: "translateY(-50%)", color: "var(--muted)" }} />
            <input
              id="sq"
              className="input"
              style={{ paddingLeft: "36px" }}
              type="search"
              placeholder="Roll number or name"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        <div className="field">
          <label>Residence</label>
          <select
            className="select"
            value={residenceFilter}
            onChange={(e) => setResidenceFilter(e.target.value)}
          >
            <option value="all">All Residences</option>
            <option value="Hosteller">Hosteller</option>
            <option value="Day Scholar">Day Scholar</option>
          </select>
        </div>

        <button className="btn btn-primary" onClick={() => setIsAddOpen(true)}>
          <Plus size={16} /> Add Student
        </button>

        <button className="btn" onClick={handleExportCSV}>
          <Download size={16} /> Export Roster CSV
        </button>

        <label className="btn" style={{ cursor: "pointer" }}>
          <Upload size={16} /> Import Roster CSV
          <input
            type="file"
            accept=".csv,text/csv"
            style={{ display: "none" }}
            onChange={handleImportCSV}
          />
        </label>
      </div>

      <div className="row small" style={{ marginBottom: "10px" }}>
        Showing {filtered.length} of {students.length} students. Indices correspond to FPGA registers 0..62.
      </div>

      <div className="tbl-wrap">
        <table>
          <thead>
            <tr>
              <th>Roll number</th>
              <th>Name</th>
              <th>Email</th>
              <th>Department</th>
              <th>Class</th>
              <th>Sem</th>
              <th>Gender</th>
              <th>Residence</th>
              <th>FPGA Bit</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((s) => (
              <tr key={s.rollNumber}>
                <td><span className="rollc">{s.rollNumber}</span></td>
                <td>
                  <button
                    className="th-btn"
                    style={{ fontWeight: 600 }}
                    onClick={() => { setEditErr(""); setSelectedStudent({ ...s }); }}
                  >
                    {s.name}
                  </button>
                </td>
                <td>{s.email}</td>
                <td>{s.department}</td>
                <td>{s.classSection}</td>
                <td>{s.semester}</td>
                <td>
                  <span className={`badge ${s.gender === "Boy" ? "info" : "ok"}`}>
                    {s.gender}
                  </span>
                </td>
                <td>
                  <span className={`badge ${s.residence === "Hosteller" ? "info" : "muted"}`}>
                    {s.residence}
                  </span>
                </td>
                <td>Bit {s.hardwareIndex}</td>
                <td>
                  <button
                    className="btn btn-sm"
                    onClick={() => { setEditErr(""); setSelectedStudent({ ...s }); }}
                  >
                    <Edit size={14} /> Edit
                  </button>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={10} style={{ textAlign: "center", padding: "24px", color: "var(--muted)" }}>
                  No student records found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Add Student Modal */}
      <Modal
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        title="Add New Student"
        wide
      >
        <p className="muted" style={{ marginBottom: "16px" }}>
          Register a new student into the active roster and assign a 64-bit FPGA register bit.
        </p>
        <form onSubmit={handleCreateStudent}>
          <div className="formgrid">
            <div className="field">
              <label>Roll Number</label>
              <input
                className="input"
                placeholder="25EV064"
                required
                value={newRoll}
                onChange={(e) => setNewRoll(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Full Name</label>
              <input
                className="input"
                placeholder="Student Name"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Email Address</label>
              <input
                className="input"
                type="email"
                placeholder="student@rmkcet.ac.in"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Department</label>
              <input
                className="input"
                required
                value={newDept}
                onChange={(e) => setNewDept(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Class / Section</label>
              <input
                className="input"
                required
                value={newCls}
                onChange={(e) => setNewCls(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Semester</label>
              <input
                className="input"
                type="number"
                min="1"
                max="8"
                required
                value={newSem}
                onChange={(e) => setNewSem(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label>Gender</label>
              <select
                className="select"
                value={newGender}
                onChange={(e) => setNewGender(e.target.value as "Boy" | "Girl")}
              >
                <option value="Boy">Boy</option>
                <option value="Girl">Girl</option>
              </select>
            </div>
            <div className="field">
              <label>Residence</label>
              <select
                className="select"
                value={newRes}
                onChange={(e) => setNewRes(e.target.value as "Hosteller" | "Day Scholar")}
              >
                <option value="Hosteller">Hosteller</option>
                <option value="Day Scholar">Day Scholar</option>
              </select>
            </div>
          </div>
          {formErr && <div className="err" style={{ marginTop: "10px" }}>{formErr}</div>}
          <div className="dlg-actions">
            <button type="button" className="btn" onClick={() => setIsAddOpen(false)}>
              Cancel
            </button>
            <button className="btn btn-primary" type="submit">
              Create Student
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Student Modal */}
      {selectedStudent && (
        <Modal
          isOpen={true}
          onClose={() => setSelectedStudent(null)}
          title={`Edit Student · ${selectedStudent.rollNumber}`}
          wide
        >
          <form onSubmit={handleUpdateStudent}>
            <div className="formgrid">
              <div className="field">
                <label>Roll Number (Fixed FPGA ID)</label>
                <input className="input" value={selectedStudent.rollNumber} disabled />
              </div>
              <div className="field">
                <label>Full Name</label>
                <input
                  className="input"
                  required
                  value={selectedStudent.name}
                  onChange={(e) => setSelectedStudent({ ...selectedStudent, name: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Email Address</label>
                <input
                  className="input"
                  type="email"
                  required
                  value={selectedStudent.email}
                  onChange={(e) => setSelectedStudent({ ...selectedStudent, email: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Department</label>
                <input
                  className="input"
                  required
                  value={selectedStudent.department}
                  onChange={(e) => setSelectedStudent({ ...selectedStudent, department: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Class / Section</label>
                <input
                  className="input"
                  required
                  value={selectedStudent.classSection}
                  onChange={(e) => setSelectedStudent({ ...selectedStudent, classSection: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Gender</label>
                <select
                  className="select"
                  value={selectedStudent.gender}
                  onChange={(e) => setSelectedStudent({ ...selectedStudent, gender: e.target.value as "Boy" | "Girl" })}
                >
                  <option value="Boy">Boy</option>
                  <option value="Girl">Girl</option>
                </select>
              </div>
              <div className="field">
                <label>Residence</label>
                <select
                  className="select"
                  value={selectedStudent.residence}
                  onChange={(e) => setSelectedStudent({ ...selectedStudent, residence: e.target.value as "Hosteller" | "Day Scholar" })}
                >
                  <option value="Hosteller">Hosteller</option>
                  <option value="Day Scholar">Day Scholar</option>
                </select>
              </div>
            </div>

            {editErr && <div className="err" style={{ marginTop: "10px" }}>{editErr}</div>}

            <div className="dlg-actions">
              <button
                type="button"
                className="btn btn-danger"
                disabled={isSavingEdit}
                onClick={() => handleDeleteStudent(selectedStudent.id, selectedStudent.rollNumber)}
              >
                <Trash2 size={16} /> Delete
              </button>
              <button type="button" className="btn" disabled={isSavingEdit} onClick={() => setSelectedStudent(null)}>
                Cancel
              </button>
              <button className="btn btn-primary" type="submit" disabled={isSavingEdit}>
                {isSavingEdit ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
};

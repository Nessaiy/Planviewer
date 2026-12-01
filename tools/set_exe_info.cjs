// Setzt Programmsymbol und Versionsinformationen der EXE (ohne Wine)
const fs = require('fs');
const ResEdit = require('resedit');
const [exe, ico, version] = process.argv.slice(2);
const data = fs.readFileSync(exe);
const exeObj = ResEdit.NtExecutable.from(data, { ignoreCert: true });
const res = ResEdit.NtExecutableResource.from(exeObj);
const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(ico));
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
const groupId = groups.length ? groups[0].id : 1;
const lang = groups.length ? groups[0].lang : 1033;
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, groupId, lang, iconFile.icons.map(i => i.data));
const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0] || ResEdit.Resource.VersionInfo.createEmpty();
const [a, b, c] = version.split('.').map(Number);
vi.setFileVersion(a, b, c, 0, 1033);
vi.setProductVersion(a, b, c, 0, 1033);
vi.setStringValues({ lang: 1033, codepage: 1200 }, {
  FileDescription: 'Planviewer', ProductName: 'Planviewer', CompanyName: 'Ingenieurbüro Kuhlmann GbR',
  LegalCopyright: 'Ingenieurbüro Kuhlmann GbR', OriginalFilename: 'Planviewer.exe', InternalName: 'Planviewer',
  FileVersion: version, ProductVersion: version
});
vi.outputToResourceEntries(res.entries);
res.outputResource(exeObj);
fs.writeFileSync(exe, Buffer.from(exeObj.generate()));
console.log('EXE-Info gesetzt:', exe, version);

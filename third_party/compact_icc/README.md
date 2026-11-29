# Compact ICC P3 profiles

The recording addon embeds two RGB matrix profiles derived from [Compact ICC Profiles at revision `bdd8466`](https://github.com/saucecontrol/Compact-ICC-Profiles/tree/bdd84663061bc4ae95ca70decff54f581e27f702). The upstream project dedicates all profiles to the public domain under [CC0 1.0](LICENSE.CC0). Each profile retains its embedded CC0 notice.

| Upstream file | SHA-256 of upstream bytes | Embedded description | SHA-256 of embedded bytes |
| --- | --- | --- | --- |
| [DisplayP3-v4.icc](https://github.com/saucecontrol/Compact-ICC-Profiles/blob/bdd84663061bc4ae95ca70decff54f581e27f702/profiles/DisplayP3-v4.icc) | `cb51de38e482ee974c0c76b9689e16aad04bad16e226fed2f30c842d15ff3a3d` | Display P3 | `671f151bb984ba29fc79942c4b22d83b31a03f93a0e42fae48efe950ebbf2022` |
| [DCI-P3-v4.icc](https://github.com/saucecontrol/Compact-ICC-Profiles/blob/bdd84663061bc4ae95ca70decff54f581e27f702/profiles/DCI-P3-v4.icc) | `58ac463ea778e9b70692971dd4ba9071363a03aba77043894162b1ad6c051da7` | DCI P3 DCI | `f4557364b1e413526a754b237008881a09f7eb9005c49693ab9d2dd90111ee6c` |

The v4 `desc` tag uses the full profile name so a saved image and its recording metadata agree. The edit updates the UTF-16BE string, four-byte alignment, tag offsets, profile length and v4 profile ID. The chromatic adaptation, colorants, tone curves and white point use the upstream payloads. The two byte arrays in [p3_profiles.h](p3_profiles.h) compile into the addon.

Display P3 uses D65 white and the sRGB transfer curve. DCI P3 DCI uses the cinema white point and gamma 2.6. The reference definitions and comparison profiles are in the ICC registry. [Display P3](https://registry.color.org/rgb-registry/displayp3) · [DCI P3](https://registry.color.org/rgb-registry/dcip3)

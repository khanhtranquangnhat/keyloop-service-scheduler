# DEC-003: Skill-Based Technician Qualification

**Status:** Accepted, amended by DEC-017 (technician selection is optional; see BR-010a)

## Context

Technicians may have different experience levels, such as Junior, Mid-level, and Senior.

However, seniority alone does not establish whether a Technician is qualified to perform a particular Service.

A Technician with less experience may possess the required Skill, while a more experienced Technician may not specialize in that Service.

## Decision

Technician qualification is determined by Skills.

Each Service requires exactly one Skill in the MVP.

A Technician is qualified when they possess the Skill required by the selected Service.

Customers can select a preferred Technician from the qualified and available Technicians.

Seniority and proficiency levels are not part of the MVP qualification model.

## Consequences

- Qualification is based on explicit capability rather than an assumed experience hierarchy.
- Adding new Services does not require introducing new seniority levels.
- Technician skill management remains independent of Appointment scheduling.
- Future support for proficiency levels, certifications, or multiple required Skills can extend the qualification model.
- Automatic Technician assignment is not required in the MVP.

package com.abdullah.msal2.expenses;

import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;

/**
 * Description suggestions for a category (R-ENT-12), from M-SAL's {@code suggestNames}.
 * <p>
 * The most used names first, then the most recently used, then alphabetical. Spelling variants
 * (أ/ا, ة/ه, case, as in {@link EntrySearch#key}) count as one name and show the latest spelling.
 * With no history at all, the category's starter names are offered (for food: ريوق، غدا، عشا).
 */
public final class NameSuggestions {

	public static final int DEFAULT_LIMIT = 4;

	/** Old entries first, so later ones win ties like the array order in M-SAL. */
	private static final Comparator<EntryData> OLDEST_FIRST = Comparator.comparing(EntryData::createdAt)
			.thenComparing(e -> e.id().toString());

	private static final class Group {
		String name;
		int count;
		LocalDate day;
		Instant at;
	}

	/** A description and the details written under it, most used first. */
	public record Details(String name, List<String> details) {
	}

	private NameSuggestions() {
	}

	/**
	 * @param starters the category's default suggestions ({@code category_templates.default_suggestions})
	 */
	public static List<String> suggest(List<EntryData> entries, UUID categoryId, int limit, List<String> starters) {
		List<String> names = ranked(ofCategory(entries, categoryId), EntryData::name, limit);
		return names.isEmpty() ? starters.stream().limit(limit).toList() : names;
	}

	/**
	 * What was written before under each description of the category (D-60), ranked as the
	 * descriptions are. Descriptions that never had a detail are left out.
	 */
	public static List<Details> details(List<EntryData> entries, UUID categoryId, int limit) {
		Map<String, List<EntryData>> byName = new LinkedHashMap<>();
		for (EntryData entry : ofCategory(entries, categoryId)) {
			if (!EntryRules.cleanName(entry.detail()).isEmpty()) {
				byName.computeIfAbsent(EntrySearch.key(entry.name()), k -> new ArrayList<>()).add(entry);
			}
		}
		return byName.values().stream()
				.map(list -> new Details(EntryRules.cleanName(list.getLast().name()), ranked(list, EntryData::detail, limit)))
				.toList();
	}

	private static List<EntryData> ofCategory(List<EntryData> entries, UUID categoryId) {
		return entries.stream().filter(e -> e.isLive() && categoryId.equals(e.categoryId())).sorted(OLDEST_FIRST).toList();
	}

	/** @param entries oldest first */
	private static List<String> ranked(List<EntryData> entries, Function<EntryData, String> text, int limit) {
		Map<String, Group> groups = new LinkedHashMap<>();
		for (EntryData entry : entries) {
			String name = EntryRules.cleanName(text.apply(entry));
			if (name.isEmpty()) {
				continue;
			}
			Group group = groups.get(EntrySearch.key(name));
			if (group == null) {
				group = new Group();
				group.name = name;
				group.count = 1;
				group.day = entry.date();
				group.at = entry.createdAt();
				groups.put(EntrySearch.key(name), group);
			}
			else {
				group.count++;
				boolean later = entry.date().isAfter(group.day)
						|| (entry.date().equals(group.day) && !entry.createdAt().isBefore(group.at));
				if (later) {
					group.name = name;
					group.day = entry.date();
					group.at = entry.createdAt();
				}
			}
		}
		return groups.values().stream()
				.sorted(Comparator.comparingInt((Group g) -> g.count).reversed()
						.thenComparing((Group g) -> g.day, Comparator.reverseOrder())
						.thenComparing((Group g) -> g.at, Comparator.reverseOrder())
						.thenComparing(g -> g.name))
				.limit(limit)
				.map(g -> g.name)
				.toList();
	}
}

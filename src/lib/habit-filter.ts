export function filterHabits<T extends { name: string; category: string | null }>(
  habits: T[],
  query: string,
  category: string,
  allCategory: string
): T[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();

  return habits.filter((habit) => {
    const matchesQuery =
      normalizedQuery.length === 0 ||
      habit.name.toLocaleLowerCase().includes(normalizedQuery);
    const matchesCategory =
      category === allCategory || habit.category === category;

    return matchesQuery && matchesCategory;
  });
}

import type { SupportedLanguage } from '../types/chart';

export type ExampleKey = 'binarySearch' | 'fizzBuzz' | 'factorial';

export interface ExamplePreset {
  key: ExampleKey;
  label: string;
}

export const EXAMPLE_PRESETS: ExamplePreset[] = [
  { key: 'binarySearch', label: 'Binary Search' },
  { key: 'fizzBuzz', label: 'FizzBuzz' },
  { key: 'factorial', label: 'Factorial' },
];

export const STARTER_COVERAGE_CALLS: Record<ExampleKey, string[]> = {
  binarySearch: ['binary_search([1, 3, 5, 7, 9], 7)'],
  fizzBuzz: ['fizz_buzz(3)'],
  factorial: ['factorial(5)'],
};

export const LANGUAGE_META: Record<
  SupportedLanguage,
  { label: string; monacoId: string; fileExt: string }
> = {
  python: { label: 'Python', monacoId: 'python', fileExt: 'py' },
  javascript: { label: 'JavaScript', monacoId: 'javascript', fileExt: 'js' },
  java: { label: 'Java', monacoId: 'java', fileExt: 'java' },
  cpp: { label: 'C++', monacoId: 'cpp', fileExt: 'cpp' },
};

export const EXAMPLES: Record<SupportedLanguage, Record<ExampleKey, string>> = {
  python: {
    binarySearch: `def binary_search(arr, target):
    left = 0
    right = len(arr) - 1

    while left <= right:
        mid = (left + right) // 2
        if arr[mid] == target:
            return mid
        elif arr[mid] < target:
            left = mid + 1
        else:
            right = mid - 1

    return -1
`,
    fizzBuzz: `def fizz_buzz(n):
    for i in range(1, n + 1):
        if i % 15 == 0:
            print("FizzBuzz")
        elif i % 3 == 0:
            print("Fizz")
        elif i % 5 == 0:
            print("Buzz")
        else:
            print(i)
`,
    factorial: `def factorial(n):
    if n < 0:
        return -1
    if n == 0 or n == 1:
        return 1

    result = 1
    for i in range(2, n + 1):
        result *= i
    return result
`,
  },

  javascript: {
    binarySearch: `function binarySearch(arr, target) {
  let left = 0;
  let right = arr.length - 1;

  while (left <= right) {
    const mid = Math.floor((left + right) / 2);
    if (arr[mid] === target) {
      return mid;
    } else if (arr[mid] < target) {
      left = mid + 1;
    } else {
      right = mid - 1;
    }
  }

  return -1;
}
`,
    fizzBuzz: `function fizzBuzz(n) {
  for (let i = 1; i <= n; i++) {
    if (i % 15 === 0) {
      console.log("FizzBuzz");
    } else if (i % 3 === 0) {
      console.log("Fizz");
    } else if (i % 5 === 0) {
      console.log("Buzz");
    } else {
      console.log(i);
    }
  }
}
`,
    factorial: `function factorial(n) {
  if (n < 0) {
    return -1;
  }
  if (n === 0 || n === 1) {
    return 1;
  }

  let result = 1;
  for (let i = 2; i <= n; i++) {
    result *= i;
  }
  return result;
}
`,
  },

  java: {
    binarySearch: `public class BinarySearch {
    public static int search(int[] arr, int target) {
        int left = 0;
        int right = arr.length - 1;

        while (left <= right) {
            int mid = (left + right) / 2;
            if (arr[mid] == target) {
                return mid;
            } else if (arr[mid] < target) {
                left = mid + 1;
            } else {
                right = mid - 1;
            }
        }

        return -1;
    }
}
`,
    fizzBuzz: `public class FizzBuzz {
    public static void run(int n) {
        for (int i = 1; i <= n; i++) {
            if (i % 15 == 0) {
                System.out.println("FizzBuzz");
            } else if (i % 3 == 0) {
                System.out.println("Fizz");
            } else if (i % 5 == 0) {
                System.out.println("Buzz");
            } else {
                System.out.println(i);
            }
        }
    }
}
`,
    factorial: `public class Factorial {
    public static long compute(int n) {
        if (n < 0) {
            return -1;
        }
        if (n == 0 || n == 1) {
            return 1;
        }

        long result = 1;
        for (int i = 2; i <= n; i++) {
            result *= i;
        }
        return result;
    }
}
`,
  },

  cpp: {
    binarySearch: `#include <vector>

int binarySearch(const std::vector<int>& arr, int target) {
    int left = 0;
    int right = static_cast<int>(arr.size()) - 1;

    while (left <= right) {
        int mid = left + (right - left) / 2;
        if (arr[mid] == target) {
            return mid;
        } else if (arr[mid] < target) {
            left = mid + 1;
        } else {
            right = mid - 1;
        }
    }

    return -1;
}
`,
    fizzBuzz: `#include <iostream>

void fizzBuzz(int n) {
    for (int i = 1; i <= n; i++) {
        if (i % 15 == 0) {
            std::cout << "FizzBuzz\\n";
        } else if (i % 3 == 0) {
            std::cout << "Fizz\\n";
        } else if (i % 5 == 0) {
            std::cout << "Buzz\\n";
        } else {
            std::cout << i << "\\n";
        }
    }
}
`,
    factorial: `long long factorial(int n) {
    if (n < 0) {
        return -1;
    }
    if (n == 0 || n == 1) {
        return 1;
    }

    long long result = 1;
    for (int i = 2; i <= n; i++) {
        result *= i;
    }
    return result;
}
`,
  },
};
